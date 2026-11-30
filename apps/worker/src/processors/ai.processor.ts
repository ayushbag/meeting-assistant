import { Job } from 'bullmq';
import { prisma } from '@repo/db';
import { AI_STAGES, type AIProcessingJob } from '@repo/queue';
import { logger } from '@repo/logger';

import { env } from '../config/app.config.js';
import {
    AiPipelineError,
    asAiPipelineError,
    getAiBackoffDelay,
} from '../services/ai-error.service.js';
import { getRecordingById } from '../services/recording.service.js';
import {
    markCompleted,
    markFailed,
    markRetryWaiting,
    markSummarizing,
    startAIProcessing,
} from '../services/meeting-status.service.js';
import { downloadToTemp } from '../services/storage.service.js';
import { cleanupTempFiles } from '../services/media.service.js';
import {
    createTranscript,
    isUsableTranscript,
    transcribeAudio,
    type TranscriptionResult,
} from '../services/transcription.service.js';
import { runIntelligencePipeline } from '../services/intelligence/pipeline.js';
import { indexMeetingForRag } from '../services/rag/indexing.service.js';
import { runSummaryPipeline } from '../services/summary/pipeline.js';

/**
 * AI-processing job (high concurrency — this step is network-bound):
 *
 * download extracted WAV → Gemini transcription → persist transcript →
 * generate summary and analyze meeting intelligence in parallel.
 *
 * Runs on the same box as the media worker but on its own queue, so ffmpeg
 * bursts can never starve it (learning/architecture-decisions.md §6/§7).
 */
export const processAIJob = async (job: Job<AIProcessingJob>) => {
    const fromIntelligence = job.data.fromStage === AI_STAGES.INTELLIGENCE;

    logger.info(
        {
            recordingId: job.data.recordingId,
            correlationId: job.data.correlationId ?? job.data.attemptId,
            requestId: job.data.requestId ?? job.data.correlationId ?? job.data.attemptId,
            fromStage: job.data.fromStage ?? AI_STAGES.TRANSCRIPTION,
        },
        fromIntelligence
            ? 'Resuming intelligence from stored transcript...'
            : 'Transcribing audio...',
    );

    const recording = await getRecordingById(job.data.recordingId);

    let wavPath = '';

    try {
        let transcript: string;
        let transcription: TranscriptionResult | undefined;

        if (fromIntelligence) {
            // Transcript is already durable: skip download and Gemini speech entirely.
            await markSummarizing(recording.id, recording.meetingId);

            const stored = await prisma.transcript.findUnique({
                where: { meetingId: recording.meetingId },
                select: { content: true },
            });

            const storedContent = stored?.content;
            if (!isUsableTranscript(storedContent)) {
                throw new Error(
                    'Stored transcript is missing or unusable; cannot resume intelligence.',
                );
            }

            transcript = storedContent as string;
        } else {
            await startAIProcessing(recording.id, recording.meetingId);

            if (!recording.audioFileKey) {
                throw new Error(
                    'Recording has no extracted audio; media-extraction job must run first.',
                );
            }

            wavPath = await downloadToTemp(
                recording.id,
                recording.audioFileName ?? 'audio.wav',
                recording.audioFileKey,
            );

            try {
                transcription = await transcribeAudio(wavPath, {
                    meetingId: recording.meetingId,
                    correlationId: job.data.correlationId ?? job.data.attemptId,
                    requestId: job.data.requestId ?? job.data.correlationId ?? job.data.attemptId,
                });
                transcript = transcription.text;
            } catch (error) {
                throw asAiPipelineError(error, 'Transcription', 'TRANSCRIPTION_FAILED');
            }

            if (!isUsableTranscript(transcript)) {
                throw new AiPipelineError(
                    `Transcription produced no usable transcript; later stages were skipped (minimum ${env.MIN_TRANSCRIPT_CHARS} characters).`,
                    'TRANSCRIPTION_EMPTY',
                );
            }

            // Upsert keeps one transcript row even when an earlier attempt succeeded.
            await createTranscript(recording.meetingId, transcript, {
                provider: transcription?.provider,
                model: transcription?.model,
                promptVersion: transcription?.promptVersion,
                audioSha256: transcription?.audioSha256,
            });

            // Transcript is durable; summary and intelligence can now run in parallel.
            await markSummarizing(recording.id, recording.meetingId);
        }

        // Generate the Markdown summary and persist meeting intelligence.
        await Promise.all([
            runSummaryPipeline(transcript, recording.meetingId),
            runIntelligencePipeline(transcript, recording.meetingId),
        ]);

        await indexMeetingForRag(recording.meetingId);

        await markCompleted(recording.id, recording.meetingId);
    } catch (rawError) {
        const error = asAiPipelineError(rawError, 'AI processing', 'AI_PROCESSING_FAILED');
        const maxAttempts = job.opts.attempts ?? 1;
        const canRetryAutomatically =
            error.kind !== undefined &&
            error.kind !== 'permanent' &&
            job.attemptsMade < maxAttempts;

        if (canRetryAutomatically) {
            await markRetryWaiting(recording.id, recording.meetingId, error, {
                stage: fromIntelligence ? 'intelligence' : 'transcription',
                failureCode: error.code,
                attempt: job.attemptsMade,
                maxAttempts,
                nextRetryAt: new Date(
                    Date.now() + getAiBackoffDelay(job.attemptsMade, undefined, error),
                ),
                provider: error.provider,
                requestId: error.requestId,
            });
        } else {
            await markFailed(recording.id, recording.meetingId, error, {
                processingStage: fromIntelligence ? 'intelligence' : 'transcription',
                failureCode: error.code,
                attempt: job.attemptsMade,
                maxAttempts,
                provider: error.provider,
                requestId: error.requestId,
            });
        }

        throw error;
    } finally {
        // Cleanup temp files
        await cleanupTempFiles(wavPath);
    }
};
