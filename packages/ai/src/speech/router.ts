import { stat } from 'node:fs/promises';

import { AIProviderError, toAIProviderError } from '../errors.js';
import { type ProviderGate } from '../resilience/provider-gate.js';
import { sleep } from '../resilience/types.js';
import { formatPromptTimestamp, SPEECH_PROMPT_VERSION } from './prompt.js';
import { nextSpeakerIndexAfter, speakerNumber } from './transcript-parser.js';
import {
    SpeechToTextConfig,
    SpeechToTextProvider,
    SpeechToTextProviderType,
    TranscribeRequest,
    TranscribeResponse,
    TranscriptSegment,
} from './types.js';

export interface SpeechProviderEntry {
    name: SpeechToTextProviderType;
    provider: SpeechToTextProvider;
    config: SpeechToTextConfig;
}

export interface AudioChunk {
    audioPath: string;
    mimeType: string;
    audioSeconds: number;
    startOffsetSeconds: number;
}

export interface AudioChunker {
    chunk(request: TranscribeRequest, maxFileBytes: number): Promise<AudioChunk[]>;
    cleanup(chunks: AudioChunk[]): Promise<void>;
}

export type SpeechRouterEventKind = 'attempt' | 'success' | 'fallback' | 'skipped' | 'failure';

export interface SpeechRouterEvent {
    provider: SpeechToTextProviderType;
    kind: SpeechRouterEventKind;
    message: string;
    waitMs?: number;
    error?: AIProviderError;
    meetingId?: string;
    correlationId?: string;
    requestId?: string;
}

export interface SpeechProviderRouterConfig {
    providers: SpeechProviderEntry[];
    gate?: ProviderGate;
    chunker?: AudioChunker;
    onEvent?: (event: SpeechRouterEvent) => void;
}

type ProviderAttempt =
    | { kind: 'success'; response: TranscribeResponse }
    | { kind: 'retryable'; error: AIProviderError };

const estimatedAudioSeconds = (sizeBytes: number, mimeType: string): number => {
    if (!mimeType.includes('wav')) return 0;
    return Math.max(0, (sizeBytes - 44) / 32_000);
};

const mergeChunkResponses = (
    chunks: AudioChunk[],
    responses: TranscribeResponse[],
): TranscribeResponse => {
    const combined = chunks
        .map((chunk, index) => ({ chunk, response: responses[index] }))
        .filter((entry): entry is { chunk: AudioChunk; response: TranscribeResponse } =>
            Boolean(entry.response),
        )
        .sort((a, b) => a.chunk.startOffsetSeconds - b.chunk.startOffsetSeconds);

    const text = combined
        .map(({ response }) => response.text.trim())
        .filter(Boolean)
        .join('\n');

    const segments: TranscriptSegment[] = [];
    let nextSpeakerIndex = 1;

    for (const { chunk, response } of combined) {
        // Labels restart inside each independent provider call, so remap them
        // against the global numbering before storing participants.
        const speakerMap = new Map<string, string>();

        for (const segment of response.segments ?? []) {
            const start = segment.start + chunk.startOffsetSeconds;
            const end = segment.end + chunk.startOffsetSeconds;
            const previous = segments[segments.length - 1];
            if (previous && start < previous.end - 0.5) continue;

            let speaker: string | undefined;
            if (segment.speaker) {
                const localIndex = speakerNumber(segment.speaker);
                const localKey = localIndex === null ? segment.speaker : `Speaker ${localIndex}`;
                let globalLabel = speakerMap.get(localKey);

                if (!globalLabel) {
                    if (localIndex !== null && localIndex >= nextSpeakerIndex) {
                        globalLabel = `Speaker ${localIndex}`;
                        nextSpeakerIndex = localIndex + 1;
                    } else {
                        globalLabel = `Speaker ${nextSpeakerIndex}`;
                        nextSpeakerIndex += 1;
                    }
                    speakerMap.set(localKey, globalLabel);
                }

                speaker = globalLabel;
            }

            segments.push({
                start,
                end,
                text: segment.text,
                ...(speaker ? { speaker } : {}),
            });
        }
    }

    const first = combined[0]?.response;
    return {
        text,
        provider: first?.provider,
        model: first?.model,
        promptVersion: first?.promptVersion ?? SPEECH_PROMPT_VERSION,
        segments: segments.length > 0 ? segments : undefined,
    };
};

export const createSpeechProviderRouter = (
    config: SpeechProviderRouterConfig,
): SpeechToTextProvider => {
    const emit = (event: SpeechRouterEvent, request?: TranscribeRequest): void => {
        config.onEvent?.({
            meetingId: request?.metadata?.meetingId,
            correlationId: request?.metadata?.correlationId,
            requestId: request?.metadata?.requestId,
            ...event,
        });
    };

    const attempt = async (
        entry: SpeechProviderEntry,
        request: TranscribeRequest,
        audioSeconds: number,
    ): Promise<ProviderAttempt> => {
        emit(
            {
                provider: entry.name,
                kind: 'attempt',
                message: 'Attempting transcription',
                waitMs: 0,
            },
            request,
        );

        if (config.gate) {
            const decision = await config.gate.acquire(entry.name, audioSeconds);
            if (!decision.allowed) {
                const error = new AIProviderError({
                    provider: entry.name,
                    kind: 'rate-limit',
                    message: `Provider skipped: ${decision.reason}`,
                    retryAfterMs: decision.waitMs,
                });
                emit(
                    {
                        provider: entry.name,
                        kind: 'skipped',
                        message: error.message,
                        waitMs: decision.waitMs,
                        error,
                    },
                    request,
                );
                return { kind: 'retryable', error };
            }
            if (decision.waitMs > 0) await sleep(decision.waitMs);
        }

        try {
            const response = await entry.provider.transcribe(request);
            await config.gate?.recordSuccess(entry.name);
            emit(
                {
                    provider: entry.name,
                    kind: 'success',
                    message: 'Transcription succeeded',
                },
                request,
            );
            return {
                kind: 'success',
                response: {
                    ...response,
                    provider: response.provider ?? entry.name,
                    model: response.model ?? entry.config.model,
                    promptVersion: response.promptVersion ?? SPEECH_PROMPT_VERSION,
                },
            };
        } catch (error) {
            const normalized = toAIProviderError(error, entry.name);
            await config.gate?.recordFailure(entry.name, normalized);
            emit(
                {
                    provider: entry.name,
                    kind: 'failure',
                    message: normalized.message,
                    error: normalized,
                },
                request,
            );
            return { kind: 'retryable', error: normalized };
        }
    };

    return {
        async transcribe(request: TranscribeRequest): Promise<TranscribeResponse> {
            const errors: AIProviderError[] = [];
            const fileSize = (await stat(request.audioPath)).size;
            const defaultAudioSeconds =
                request.metadata?.audioSeconds ?? estimatedAudioSeconds(fileSize, request.mimeType);

            for (const [index, entry] of config.providers.entries()) {
                if (index > 0) {
                    emit(
                        {
                            provider: entry.name,
                            kind: 'fallback',
                            message: 'Falling back to next provider',
                        },
                        request,
                    );
                }

                const maxBytes = entry.config.maxFileBytes ?? 0;
                const needsChunking = maxBytes > 0 && fileSize > maxBytes;

                if (!needsChunking) {
                    const result = await attempt(entry, request, defaultAudioSeconds);
                    if (result.kind === 'success') return result.response;
                    if (result.error.kind === 'permanent') throw result.error;
                    errors.push(result.error);
                    continue;
                }

                if (!config.chunker) {
                    const error = new AIProviderError({
                        provider: entry.name,
                        kind: 'permanent',
                        message: `Audio file is ${fileSize} bytes, above the ${maxBytes}-byte provider limit, and no chunker is configured`,
                    });
                    emit(
                        { provider: entry.name, kind: 'skipped', message: error.message, error },
                        request,
                    );
                    throw error;
                }

                const chunks = await config.chunker.chunk(request, maxBytes);
                try {
                    // Speaker continuity needs the previous chunk's labels, so chunks
                    // are transcribed in order rather than concurrently.
                    const results: ProviderAttempt[] = [];
                    let nextSpeakerIndex = 1;

                    for (const chunk of chunks) {
                        const result = await attempt(
                            entry,
                            {
                                audioPath: chunk.audioPath,
                                mimeType: chunk.mimeType,
                                metadata: {
                                    ...request.metadata,
                                    audioSeconds: chunk.audioSeconds,
                                    promptSuffix: `This is a chunk beginning at [${formatPromptTimestamp(chunk.startOffsetSeconds)}]. Continue timestamps from that offset. Continue speaker labels from Speaker ${nextSpeakerIndex}; do not restart at Speaker 1.`,
                                },
                            },
                            chunk.audioSeconds,
                        );

                        if (result.kind === 'success') {
                            nextSpeakerIndex = nextSpeakerIndexAfter(
                                result.response.segments ?? [],
                                nextSpeakerIndex,
                            );
                        }
                        results.push(result);
                    }

                    const failure = results.find(
                        (result): result is Extract<ProviderAttempt, { kind: 'retryable' }> =>
                            result.kind === 'retryable',
                    );
                    if (failure) {
                        if (failure.error.kind === 'permanent') throw failure.error;
                        errors.push(failure.error);
                        continue;
                    }

                    const responses = results.flatMap((result) =>
                        result.kind === 'success' ? [result.response] : [],
                    );
                    return mergeChunkResponses(chunks, responses);
                } finally {
                    await config.chunker.cleanup(chunks);
                }
            }

            const detail = errors.map((error) => `${error.provider}: ${error.message}`).join(' | ');
            throw new AIProviderError({
                provider: 'chain',
                kind: 'transient',
                message: `All speech providers failed. ${detail || 'No provider was available.'}`,
                cause: errors[0],
            });
        },
    };
};
