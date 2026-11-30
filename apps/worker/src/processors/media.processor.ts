import { randomUUID } from 'node:crypto';

import { Job } from 'bullmq';
import { InvalidMediaError, validateMediaFile } from '@repo/media';
import { JOB_NAMES, type AIProcessingJob, type MediaExtractionJob } from '@repo/queue';
import { logger } from '@repo/logger';
import { deleteRecording, tagRecording } from '@repo/storage';

import { env } from '../config/app.config.js';
import { getStorageClient } from '../config/storage.config.js';
import { getAIProcessingQueue } from '../config/queue.config.js';
import { getRecordingById, updateRecording } from '../services/recording.service.js';
import {
    finishMediaExtraction,
    markFailed,
    markRetryWaiting,
    startMediaExtraction,
} from '../services/meeting-status.service.js';
import { classifyAiError, getAiBackoffDelay } from '../services/ai-error.service.js';
import { assertMeetingDurationWithinLimit } from '../services/audio-guardrails.js';
import { incrementMetric } from '../services/metrics.service.js';
import { downloadToTemp } from '../services/storage.service.js';
import { cleanupTempFiles } from '../services/media.service.js';
import {
    extractAudio,
    updateRecordingAudio,
    uploadExtractedAudio,
} from '../services/audio.service.js';

/**
 * Media-extraction job (low concurrency — this is the CPU-bound step):
 *
 *   download source → ffprobe → ffmpeg (16kHz mono WAV, thread-capped, with a
 *   stream-copy short-circuit) → upload WAV → persist audio metadata →
 *   enqueue AI job → delete the source video (transient asset, D2).
 *
 * The same processor body can run as a Lambda at scale — see
 * learning/architecture-decisions.md §7 (deploy-day swap, no rewrite).
 */
const tagInvalidSource = async ({
    recordingId,
    fileKey,
    correlationId,
}: {
    recordingId: string;
    fileKey: string;
    correlationId?: string;
}) => {
    try {
        await tagRecording({
            client: getStorageClient(),
            bucket: env.S3_BUCKET_NAME,
            fileKey,
            tags: {
                'meetinglens-status': 'invalid',
                'meetinglens-recording-id': recordingId,
            },
        });
    } catch (error) {
        logger.warn(
            { err: error, recordingId, fileKey, requestId: correlationId },
            'Failed to tag invalid source object',
        );
    }
};

export const processMediaExtractionJob = async (job: Job<MediaExtractionJob>) => {
    logger.info(
        {
            recordingId: job.data.recordingId,
            correlationId: job.data.correlationId,
            requestId: job.data.requestId ?? job.data.correlationId,
        },
        'Extracting audio...',
    );

    const recording = await getRecordingById(job.data.recordingId);

    let localPath = '';
    let wavPath = '';

    try {
        await startMediaExtraction(recording.id, recording.meetingId);

        localPath = await downloadToTemp(recording.id, recording.fileName, recording.fileKey);

        const metadata = await validateMediaFile(localPath, {
            maxDurationSeconds: env.MAX_MEETING_DURATION_SECONDS,
            maxBytes: env.MAX_UPLOAD_BYTES,
            timeoutMs: env.MEDIA_VALIDATION_TIMEOUT_MS,
            decodeSeconds: env.MEDIA_DECODE_SECONDS,
        });
        assertMeetingDurationWithinLimit(metadata.duration);

        // Update duration and size in DB
        await updateRecording(recording.id, metadata);

        if (!metadata.audio) {
            throw new Error('No audio stream found in recording; cannot extract audio.');
        }

        // Short-circuit: if the source audio is already 16kHz mono PCM, stream-copy
        // it into the WAV container instead of decoding/resampling — near-zero CPU.
        const canStreamCopy =
            metadata.audio.codec === 'pcm_s16le' &&
            metadata.audio.sampleRate === 16000 &&
            metadata.audio.channels === 1;

        wavPath = await extractAudio(localPath, { streamCopy: canStreamCopy });

        // Upload extracted audio
        const uploadedAudio = await uploadExtractedAudio(recording.meetingId, wavPath);

        // Persist uploaded audio information
        await updateRecordingAudio(recording.id, uploadedAudio);

        // Enqueue the AI job BEFORE deleting the source video: if enqueueing fails,
        // the job retries and can still re-extract from the video. jobId dedupes —
        // a retry never enqueues a second AI job.
        const aiQueue = getAIProcessingQueue();

        // A failed AI job is retained for inspection; it must never block a new
        // attempt. Every enqueue gets its own job ID, so retries are independent.
        const queued = await aiQueue.getJobs(['waiting', 'active', 'delayed', 'completed']);
        const alreadyQueued = queued.some((job) => job.data.recordingId === recording.id);

        if (!alreadyQueued) {
            const attemptId = randomUUID();
            await aiQueue.add(
                JOB_NAMES.PROCESS_AI,
                {
                    recordingId: recording.id,
                    attemptId,
                    correlationId: job.data.correlationId ?? attemptId,
                    requestId: job.data.requestId ?? job.data.correlationId ?? attemptId,
                } satisfies AIProcessingJob,
                { jobId: `${recording.id}-${attemptId}` },
            );
        }

        await finishMediaExtraction(recording.id, recording.meetingId);

        // The video is transient (D2): delete the source now that the WAV is safely
        // stored and the AI job is queued. Best-effort — cleanup failure must never
        // fail the job (an S3 lifecycle rule on recordings/ is the backstop).
        //
        // Known accepted window: if the process dies AFTER this delete but BEFORE
        // the job is marked complete, the retry fails with "File not found". That
        // is data-safe (the AI job is already queued and the WAV is stored) —
        // just failed-job noise; do not "fix" it by adding retries here.
        try {
            await deleteRecording({
                client: getStorageClient(),
                bucket: env.S3_BUCKET_NAME,
                fileKey: recording.fileKey,
            });
            logger.info({ recordingId: recording.id }, 'Source recording deleted from storage');
        } catch (error) {
            logger.error(
                { err: error, recordingId: recording.id },
                'Failed to delete source recording',
            );
        }
    } catch (error) {
        const maxAttempts = job.opts.attempts ?? 1;

        // Invalid bytes are terminal: persist diagnostics, emit an alertable
        // signal, and resolve the job so retries cannot be blocked by a failed
        // BullMQ entry. A fresh upload creates a new recording and job.
        if (error instanceof InvalidMediaError) {
            await markFailed(recording.id, recording.meetingId, error, {
                processingStage: 'media-validation',
                failureCode: error.code,
                attempt: job.attemptsMade,
                maxAttempts,
            });
            await tagInvalidSource({
                recordingId: recording.id,
                fileKey: recording.fileKey,
                correlationId: job.data.correlationId,
            });

            logger.error(
                {
                    event: 'media.invalid',
                    audit: true,
                    meetingId: recording.meetingId,
                    recordingId: recording.id,
                    reason: error.reason,
                    requestId: job.data.requestId ?? job.data.correlationId,
                },
                'Invalid media rejected by worker',
            );
            incrementMetric('media.invalid', {
                stage: 'audio-extraction',
                reason: error.reason,
                source: 'worker',
            });
            return;
        }

        const canRetryAutomatically =
            classifyAiError(error) !== 'permanent' && job.attemptsMade < maxAttempts;

        if (canRetryAutomatically) {
            await markRetryWaiting(recording.id, recording.meetingId, error, {
                stage: 'audio-extraction',
                failureCode: 'MEDIA_EXTRACTION_FAILED',
                attempt: job.attemptsMade,
                maxAttempts,
                nextRetryAt: new Date(
                    Date.now() + getAiBackoffDelay(job.attemptsMade, undefined, error as Error),
                ),
            });
        } else {
            await markFailed(recording.id, recording.meetingId, error, {
                processingStage: 'audio-extraction',
                failureCode: 'MEDIA_EXTRACTION_FAILED',
                attempt: job.attemptsMade,
                maxAttempts,
            });
        }
        throw error;
    } finally {
        // Cleanup temp files
        await cleanupTempFiles(localPath, wavPath);
    }
};
