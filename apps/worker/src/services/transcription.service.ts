import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';

import type { TranscriptSegment as SpeechSegment } from '@repo/ai';
import { transcriptRepository } from '@repo/db/repositories';
import { logger } from '@repo/logger';

import { ai, getTranscriptionCacheVersions } from '../config/ai.config.js';
import { assertAudioSizeWithinLimit } from './audio-guardrails.js';
import { isUsableTranscript } from '../utils/transcript.js';
import { isTranscriptCacheCurrent } from './transcription/cache-key.js';
import { fromStoredSegments, toStoredSegments } from './transcription/segments.js';

export { isUsableTranscript };

export interface TranscriptionResult {
    text: string;
    provider: string;
    model: string;
    promptVersion: string;
    audioSha256: string;
    segments?: SpeechSegment[];
    cacheHit?: boolean;
}

export interface TranscribeAudioOptions {
    meetingId?: string;
    correlationId?: string;
    requestId?: string;
}

const estimatedAudioSeconds = (sizeBytes: number): number => Math.max(0, (sizeBytes - 44) / 32_000);

export const transcribeAudio = async (
    wavPath: string,
    options: TranscribeAudioOptions = {},
): Promise<TranscriptionResult> => {
    const [bytes, fileStat] = await Promise.all([readFile(wavPath), stat(wavPath)]);
    const audioSha256 = createHash('sha256').update(bytes).digest('hex');

    if (options.meetingId) {
        const cached = await transcriptRepository.findTranscriptCache(options.meetingId);

        if (
            cached &&
            isUsableTranscript(cached.content) &&
            isTranscriptCacheCurrent(audioSha256, cached, getTranscriptionCacheVersions())
        ) {
            logger.info(
                {
                    meetingId: options.meetingId,
                    provider: cached.provider,
                    model: cached.model,
                    cacheHit: true,
                },
                'Transcript cache hit; skipping provider call',
            );

            return {
                text: cached.content,
                provider: cached.provider ?? 'unknown',
                model: cached.model ?? 'unknown',
                promptVersion: cached.promptVersion ?? 'unknown',
                audioSha256,
                segments: fromStoredSegments(cached.segments),
                cacheHit: true,
            };
        }
    }

    assertAudioSizeWithinLimit(fileStat.size);

    const response = await ai.speech.transcribe({
        audioPath: wavPath,
        mimeType: 'audio/wav',
        metadata: {
            meetingId: options.meetingId,
            correlationId: options.correlationId,
            requestId: options.requestId,
            audioSeconds: estimatedAudioSeconds(fileStat.size),
            audioSha256,
        },
    });

    const result: TranscriptionResult = {
        text: response.text,
        provider: response.provider ?? 'unknown',
        model: response.model ?? 'unknown',
        promptVersion: response.promptVersion ?? 'unknown',
        audioSha256,
        segments: response.segments,
        cacheHit: false,
    };

    logger.info(
        {
            meetingId: options.meetingId,
            requestId: options.requestId,
            correlationId: options.correlationId,
            provider: result.provider,
            model: result.model,
            cacheHit: result.cacheHit,
            transcriptLength: result.text.length,
            segmentCount: result.segments?.length ?? 0,
        },
        'Audio transcribed successfully',
    );

    return result;
};

export interface CreateTranscriptOptions {
    provider?: string;
    model?: string;
    promptVersion?: string;
    audioSha256?: string;
    segments?: SpeechSegment[];
}

export const createTranscript = async (
    meetingId: string,
    content: string,
    options: CreateTranscriptOptions = {},
) => {
    // Upsert (Transcript.meetingId is @unique) so a retried AI job never crashes
    // on a duplicate after the first attempt already persisted the transcript.
    const transcript = await transcriptRepository.upsertTranscript(meetingId, content, {
        provider: options.provider,
        model: options.model,
        promptVersion: options.promptVersion,
        audioSha256: options.audioSha256,
        segments: toStoredSegments(options.segments),
    });

    logger.info(
        {
            meetingId,
            transcriptId: transcript.id,
            provider: transcript.provider,
        },
        'Transcript created',
    );

    return transcript;
};
