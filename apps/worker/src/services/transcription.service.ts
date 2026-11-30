import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';

import { prisma } from '@repo/db';
import { logger } from '@repo/logger';

import { ai, getTranscriptionCacheVersions } from '../config/ai.config.js';
import { assertAudioSizeWithinLimit } from './audio-guardrails.js';
import { isUsableTranscript } from '../utils/transcript.js';
import { isTranscriptCacheCurrent } from './transcription/cache-key.js';

export { isUsableTranscript };

export interface TranscriptionResult {
    text: string;
    provider: string;
    model: string;
    promptVersion: string;
    audioSha256: string;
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
        const cached = await prisma.transcript.findUnique({
            where: { meetingId: options.meetingId },
            select: {
                content: true,
                provider: true,
                model: true,
                promptVersion: true,
                audioSha256: true,
            },
        });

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
}

export const createTranscript = async (
    meetingId: string,
    content: string,
    options: CreateTranscriptOptions = {},
) => {
    // Upsert (Transcript.meetingId is @unique) so a retried AI job never crashes
    // on a duplicate after the first attempt already persisted the transcript.
    const transcript = await prisma.transcript.upsert({
        where: {
            meetingId,
        },
        create: {
            meetingId,
            content,
            provider: options.provider,
            model: options.model,
            promptVersion: options.promptVersion,
            audioSha256: options.audioSha256,
        },
        update: {
            content,
            provider: options.provider,
            model: options.model,
            promptVersion: options.promptVersion,
            audioSha256: options.audioSha256,
        },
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
