import { readFile } from 'node:fs/promises';

import { GoogleGenAI } from '@google/genai';
import { AIProviderError, toAIProviderError } from '../../errors.js';
import { promptForRequest, SPEECH_PROMPT_VERSION } from '../prompt.js';
import { parseTimestampedTranscript } from '../transcript-parser.js';
import {
    SpeechToTextConfig,
    SpeechToTextProvider,
    TranscribeRequest,
    TranscribeResponse,
} from '../types.js';

const fileNameForMimeType = (mimeType: string): string =>
    mimeType.includes('flac') ? 'audio.flac' : mimeType.includes('mpeg') ? 'audio.mp3' : 'audio.wav';

const responseBody = async (response: Response): Promise<string> => {
    try {
        return await response.text();
    } catch {
        return '';
    }
};

const httpFailure = (message: string, response: Response, body: string): Error =>
    Object.assign(new Error(`${message} (${response.status}): ${body}`.trim()), {
        status: response.status,
    });

export const createGeminiSpeechProvider = (config: SpeechToTextConfig): SpeechToTextProvider => {
    const client = new GoogleGenAI({
        apiKey: config.apiKey,
    });

    return {
        async transcribe(request: TranscribeRequest): Promise<TranscribeResponse> {
            try {
                if (!config.apiKey) {
                    throw new AIProviderError({
                        provider: 'gemini',
                        kind: 'permanent',
                        message: 'Gemini API key is not configured',
                    });
                }

                const bytes = await readFile(request.audioPath);
                const arrayBuffer = bytes.buffer.slice(
                    bytes.byteOffset,
                    bytes.byteOffset + bytes.byteLength,
                ) as ArrayBuffer;

                const start = await fetch(
                    `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${config.apiKey}`,
                    {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-Goog-Upload-Protocol': 'resumable',
                            'X-Goog-Upload-Command': 'start',
                            'X-Goog-Upload-Header-Content-Length': String(bytes.length),
                            'X-Goog-Upload-Header-Content-Type': request.mimeType,
                            'X-Goog-Upload-File-Name': fileNameForMimeType(request.mimeType),
                        },
                        body: JSON.stringify({
                            file: {
                                mimeType: request.mimeType,
                                sizeBytes: String(bytes.length),
                            },
                        }),
                    },
                );

                if (!start.ok) {
                    throw toAIProviderError(
                        httpFailure('Gemini upload start failed', start, await responseBody(start)),
                        'gemini',
                        start.headers,
                    );
                }

                const uploadUrl = start.headers.get('x-goog-upload-url');
                if (!uploadUrl) {
                    throw new AIProviderError({
                        provider: 'gemini',
                        kind: 'transient',
                        message: 'Gemini upload URL missing from response',
                        requestId: start.headers.get('x-request-id') ?? undefined,
                    });
                }

                const uploaded = await fetch(uploadUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': request.mimeType,
                        'X-Goog-Upload-Command': 'upload, finalize',
                        'X-Goog-Upload-Offset': '0',
                    },
                    body: arrayBuffer,
                });

                if (!uploaded.ok) {
                    throw toAIProviderError(
                        httpFailure('Gemini upload failed', uploaded, await responseBody(uploaded)),
                        'gemini',
                        uploaded.headers,
                    );
                }

                const uploadPayload = (await uploaded.json()) as {
                    file?: { uri?: string; name?: string; mimeType?: string };
                };
                const file = uploadPayload.file;
                if (!file?.uri) {
                    throw new AIProviderError({
                        provider: 'gemini',
                        kind: 'transient',
                        message: 'Gemini upload response missing file URI',
                        requestId: uploaded.headers.get('x-request-id') ?? undefined,
                    });
                }

                try {
                    const response = await client.models.generateContent({
                        model: config.model,
                        contents: {
                            role: 'user',
                            parts: [
                                {
                                    text: config.prompt
                                        ? `${config.prompt}${request.metadata?.promptSuffix ? `\n${request.metadata.promptSuffix}` : ''}`
                                        : promptForRequest(request.metadata?.promptSuffix),
                                },
                                {
                                    fileData: {
                                        fileUri: file.uri,
                                        mimeType: file.mimeType ?? request.mimeType,
                                    },
                                },
                            ],
                        },
                    });

                    const text = response.text ?? '';
                    const segments = parseTimestampedTranscript(
                        text,
                        request.metadata?.audioSeconds,
                    );

                    return {
                        text,
                        provider: 'gemini',
                        model: config.model,
                        promptVersion: SPEECH_PROMPT_VERSION,
                        segments: segments.length > 0 ? segments : undefined,
                    };
                } finally {
                    // Deletion is best-effort: never mask the transcription error.
                    if (file.name) {
                        await client.files.delete({ name: file.name }).catch(() => {});
                    }
                }
            } catch (error) {
                throw toAIProviderError(error, 'gemini');
            }
        },
    };
};
