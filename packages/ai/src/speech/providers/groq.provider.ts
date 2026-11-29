import { readFile, stat } from 'node:fs/promises';

import { AIProviderError, toAIProviderError } from '../../errors.js';
import { promptForRequest, SPEECH_PROMPT_VERSION } from '../prompt.js';
import {
    SpeechToTextConfig,
    SpeechToTextProvider,
    TranscribeRequest,
    TranscribeResponse,
    TranscriptSegment,
} from '../types.js';

const GROQ_TRANSCRIPTIONS_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
const DEFAULT_MAX_FILE_BYTES = 25 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 180_000;

type GroqResponse = {
    text?: string;
    segments?: Array<{
        start?: number;
        end?: number;
        text?: string;
    }>;
};

const fileNameForMimeType = (mimeType: string): string =>
    mimeType.includes('flac') ? 'audio.flac' : mimeType.includes('mpeg') ? 'audio.mp3' : 'audio.wav';

const responseBody = async (response: Response): Promise<string> => {
    try {
        return await response.text();
    } catch {
        return '';
    }
};

const parseSegments = (segments: GroqResponse['segments']): TranscriptSegment[] =>
    (segments ?? []).flatMap((segment) => {
        if (typeof segment.text !== 'string') return [];
        return [{
            start: Number(segment.start ?? 0),
            end: Number(segment.end ?? 0),
            text: segment.text,
        }];
    });

export const createGroqSpeechProvider = (config: SpeechToTextConfig): SpeechToTextProvider => ({
    async transcribe(request: TranscribeRequest): Promise<TranscribeResponse> {
        try {
            if (!config.apiKey) {
                throw new AIProviderError({
                    provider: 'groq',
                    kind: 'permanent',
                    message: 'Groq API key is not configured',
                });
            }

            const size = (await stat(request.audioPath)).size;
            const maxFileBytes = config.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
            if (size > maxFileBytes) {
                throw new AIProviderError({
                    provider: 'groq',
                    kind: 'permanent',
                    message: `Groq free-tier file limit exceeded: ${size} bytes is above ${maxFileBytes} bytes`,
                });
            }

            const bytes = new Uint8Array(await readFile(request.audioPath));
            const form = new FormData();
            form.append('file', new Blob([bytes], { type: request.mimeType }), fileNameForMimeType(request.mimeType));
            form.append('model', config.model);
            form.append('response_format', 'verbose_json');
            if (config.language) form.append('language', config.language);
            form.append(
                'prompt',
                config.prompt
                    ? `${config.prompt}${request.metadata?.promptSuffix ? `\n${request.metadata.promptSuffix}` : ''}`
                    : promptForRequest(request.metadata?.promptSuffix),
            );

            const response = await fetch(GROQ_TRANSCRIPTIONS_URL, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${config.apiKey}`,
                },
                body: form,
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });

            if (!response.ok) {
                throw toAIProviderError(
                    Object.assign(
                        new Error(`Groq transcription failed (${response.status}): ${await responseBody(response)}`),
                        { status: response.status },
                    ),
                    'groq',
                    response.headers,
                );
            }

            let payload: GroqResponse;
            try {
                payload = (await response.json()) as GroqResponse;
            } catch (error) {
                throw new AIProviderError({
                    provider: 'groq',
                    kind: 'permanent',
                    message: `Groq returned malformed JSON: ${error instanceof Error ? error.message : String(error)}`,
                    requestId: response.headers.get('x-request-id') ?? undefined,
                    cause: error,
                });
            }

            return {
                text: payload.text ?? '',
                provider: 'groq',
                model: config.model,
                promptVersion: SPEECH_PROMPT_VERSION,
                segments: parseSegments(payload.segments),
            };
        } catch (error) {
            throw toAIProviderError(error, 'groq');
        }
    },
});
