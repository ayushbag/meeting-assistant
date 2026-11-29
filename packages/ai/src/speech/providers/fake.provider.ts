import type {
    SpeechToTextProvider,
    TranscribeRequest,
    TranscribeResponse,
    TranscriptSegment,
} from '../types.js';

export interface FakeProviderCalls {
    count: number;
    requests: TranscribeRequest[];
}

export interface FakeProviderOptions {
    name?: string;
    text?: string;
    segments?: TranscriptSegment[];
    error?: unknown;
    calls?: FakeProviderCalls;
}

/** Test-only adapter used by chaos cases; never registered by the factory. */
export const createFakeSpeechProvider = (
    options: FakeProviderOptions = {},
): { provider: SpeechToTextProvider; calls: FakeProviderCalls } => {
    const calls = options.calls ?? { count: 0, requests: [] };

    return {
        calls,
        provider: {
            async transcribe(request: TranscribeRequest): Promise<TranscribeResponse> {
                calls.count += 1;
                calls.requests.push(request);

                if (options.error !== undefined) throw options.error;

                return {
                    text: options.text ?? 'fake transcript',
                    provider: options.name ?? 'fake',
                    model: 'fake-model',
                    promptVersion: 'fake-prompt-v1',
                    segments: options.segments,
                };
            },
        },
    };
};
