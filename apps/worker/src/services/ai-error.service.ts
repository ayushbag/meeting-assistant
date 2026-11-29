import { AIErrorKind, AIProviderError, toAIProviderError } from '@repo/ai';

import { env } from '../config/app.config.js';

export type AiFailureKind = AIErrorKind;

export interface AiPipelineErrorOptions {
    code: string;
    kind?: AiFailureKind;
    provider?: string;
    retryAfterMs?: number;
    requestId?: string;
    cause?: unknown;
}

export class AiPipelineError extends Error {
    readonly code: string;
    readonly kind?: AiFailureKind;
    readonly provider?: string;
    readonly retryAfterMs?: number;
    readonly requestId?: string;

    constructor(message: string, options: AiPipelineErrorOptions | string) {
        const normalized = typeof options === 'string' ? { code: options } : options;
        super(message, normalized.cause === undefined ? undefined : { cause: normalized.cause });
        this.name = 'AiPipelineError';
        this.code = normalized.code;
        this.kind = normalized.kind;
        this.provider = normalized.provider;
        this.retryAfterMs = normalized.retryAfterMs;
        this.requestId = normalized.requestId;
    }
}

const providerOf = (error: unknown): string => {
    if (error instanceof AIProviderError) return error.provider;
    if (error instanceof AiPipelineError && error.provider) return error.provider;
    return 'provider';
};

const normalizedError = (error: unknown): AIProviderError => {
    if (error instanceof AIProviderError) return error;
    if (error instanceof AiPipelineError && error.kind) {
        return new AIProviderError({
            provider: error.provider ?? 'provider',
            kind: error.kind,
            message: error.message,
            retryAfterMs: error.retryAfterMs,
            requestId: error.requestId,
            cause: error.cause,
        });
    }
    return toAIProviderError(error, providerOf(error));
};

export const classifyAiError = (error: unknown): AiFailureKind => normalizedError(error).kind;

export const getRetryAfterMs = (error: unknown): number | undefined =>
    normalizedError(error).retryAfterMs;

export const asAiPipelineError = (
    error: unknown,
    stage: string,
    code: string,
): AiPipelineError => {
    const normalized = normalizedError(error);
    return new AiPipelineError(describeAiFailure(error, stage), {
        code,
        kind: normalized.kind,
        provider: normalized.provider === 'provider' ? undefined : normalized.provider,
        retryAfterMs: normalized.retryAfterMs,
        requestId: normalized.requestId,
        cause: error,
    });
};

export const describeAiFailure = (error: unknown, stage: string): string => {
    if (error instanceof AiPipelineError) return error.message;

    const normalized = normalizedError(error);
    const detail = normalized.message || String(error);
    const provider = normalized.provider === 'provider' ? '' : `${normalized.provider} `;

    if (normalized.kind === 'quota' || normalized.kind === 'rate-limit') {
        return `${stage} failed: ${provider}quota or rate limit reached. ${detail}`.trim();
    }
    if (normalized.kind === 'transient') {
        return `${stage} failed: transient ${provider}error. ${detail}`.trim();
    }
    return `${stage} failed: ${provider}${detail}`.trim();
};

const baseDelayFor = (kind: AiFailureKind): number => {
    if (kind === 'quota' || kind === 'rate-limit') return env.AI_QUOTA_BASE_DELAY_MS;
    if (kind === 'transient') return env.AI_TRANSIENT_BASE_DELAY_MS;
    return env.AI_PERMANENT_BASE_DELAY_MS;
};

/**
 * BullMQ custom backoff. Exponential growth is bounded and jittered so jobs
 * that hit the same provider limit do not retry in lockstep.
 */
export const getAiBackoffDelay = (
    attemptsMade: number,
    _type?: string,
    error?: Error,
): number => {
    const normalized = error ? normalizedError(error) : null;
    const kind = normalized?.kind ?? 'transient';
    const exponent = Math.max(0, Math.max(1, attemptsMade || 1) - 1);
    const exponential = baseDelayFor(kind) * 2 ** exponent;
    const jittered = Math.floor(exponential * (0.5 + Math.random() * 0.5));
    const capped = Math.min(jittered, env.AI_RETRY_MAX_DELAY_MS);
    const hinted = normalized?.retryAfterMs;

    return hinted === undefined ? capped : Math.min(Math.max(capped, hinted), env.AI_RETRY_MAX_DELAY_MS);
};
