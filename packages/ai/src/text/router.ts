import { AIProviderError, toAIProviderError } from '../errors.js';
import { type ProviderGate } from '../resilience/provider-gate.js';
import { sleep } from '../resilience/types.js';
import {
    GenerateStructuredRequest,
    GenerateTextRequest,
    GenerateTextResponse,
    TextGenerationConfig,
    TextGenerationProvider,
    TextGenerationProviderType,
} from './types.js';

export interface TextProviderEntry {
    name: TextGenerationProviderType;
    provider: TextGenerationProvider;
    config: TextGenerationConfig;
}

export type TextRouterEventKind = 'attempt' | 'success' | 'fallback' | 'skipped' | 'failure';
export type TextRouterOperation = 'text' | 'structured';

export interface TextRouterEvent {
    provider: TextGenerationProviderType;
    kind: TextRouterEventKind;
    operation: TextRouterOperation;
    message: string;
    waitMs?: number;
    error?: AIProviderError;
}

export interface TextProviderRouterConfig {
    providers: TextProviderEntry[];
    gate?: ProviderGate;
    onEvent?: (event: TextRouterEvent) => void;
}

type ProviderAttempt =
    | { kind: 'success'; response: GenerateTextResponse }
    | { kind: 'retryable'; error: AIProviderError };

export const createTextProviderRouter = (
    config: TextProviderRouterConfig,
): TextGenerationProvider => {
    const attempt = async (
        entry: TextProviderEntry,
        operation: TextRouterOperation,
        request: () => Promise<GenerateTextResponse>,
    ): Promise<ProviderAttempt> => {
        config.onEvent?.({
            provider: entry.name,
            kind: 'attempt',
            operation,
            message: 'Attempting text generation',
            waitMs: 0,
        });

        if (config.gate) {
            const decision = await config.gate.acquire(entry.name);
            if (!decision.allowed) {
                const error = new AIProviderError({
                    provider: entry.name,
                    kind: 'rate-limit',
                    message: `Provider skipped: ${decision.reason}`,
                    retryAfterMs: decision.waitMs,
                });
                config.onEvent?.({
                    provider: entry.name,
                    kind: 'skipped',
                    operation,
                    message: error.message,
                    waitMs: decision.waitMs,
                    error,
                });
                return { kind: 'retryable', error };
            }
            if (decision.waitMs > 0) await sleep(decision.waitMs);
        }

        try {
            const response = await request();
            if (!response.text.trim()) {
                throw new AIProviderError({
                    provider: entry.name,
                    kind: 'transient',
                    message: 'Provider returned an empty response',
                });
            }

            await config.gate?.recordSuccess(entry.name);
            const normalized = {
                ...response,
                provider: response.provider ?? entry.name,
                model: response.model ?? entry.config.model,
            };
            config.onEvent?.({
                provider: entry.name,
                kind: 'success',
                operation,
                message: 'Text generation succeeded',
            });
            return { kind: 'success', response: normalized };
        } catch (error) {
            const normalized = toAIProviderError(error, entry.name);
            await config.gate?.recordFailure(entry.name, normalized);
            config.onEvent?.({
                provider: entry.name,
                kind: 'failure',
                operation,
                message: normalized.message,
                error: normalized,
            });
            return { kind: 'retryable', error: normalized };
        }
    };

    const run = async (
        operation: TextRouterOperation,
        request: (entry: TextProviderEntry) => Promise<GenerateTextResponse>,
    ): Promise<GenerateTextResponse> => {
        const errors: AIProviderError[] = [];

        for (const [index, entry] of config.providers.entries()) {
            if (index > 0) {
                config.onEvent?.({
                    provider: entry.name,
                    kind: 'fallback',
                    operation,
                    message: 'Falling back to next text provider',
                });
            }

            const result = await attempt(entry, operation, () => request(entry));
            if (result.kind === 'success') return result.response;
            if (result.error.kind === 'permanent') throw result.error;
            errors.push(result.error);
        }

        const detail = errors.map((error) => `${error.provider}: ${error.message}`).join(' | ');
        throw new AIProviderError({
            provider: 'text-chain',
            kind: 'transient',
            message: `All text providers failed. ${detail || 'No provider was available.'}`,
            cause: errors[0],
        });
    };

    return {
        generateText(request: GenerateTextRequest): Promise<GenerateTextResponse> {
            return run('text', (entry) => entry.provider.generateText(request));
        },

        generateStructured(
            request: GenerateStructuredRequest,
        ): Promise<GenerateTextResponse> {
            return run('structured', (entry) =>
                entry.provider.generateStructured(request),
            );
        },
    };
};
