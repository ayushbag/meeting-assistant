export type AIErrorKind = 'quota' | 'rate-limit' | 'transient' | 'permanent';

export interface AIProviderErrorOptions {
    provider: string;
    kind: AIErrorKind;
    message: string;
    statusCode?: number;
    retryAfterMs?: number;
    requestId?: string;
    cause?: unknown;
}

/**
 * Normalized provider failure. Retry, fallback, backoff, and status decisions
 * should always be made from this shape instead of raw SDK error messages.
 */
export class AIProviderError extends Error {
    readonly provider: string;
    readonly kind: AIErrorKind;
    readonly statusCode?: number;
    readonly retryAfterMs?: number;
    readonly requestId?: string;
    readonly retryable: boolean;

    constructor(options: AIProviderErrorOptions) {
        super(options.message, options.cause === undefined ? undefined : { cause: options.cause });
        this.name = 'AIProviderError';
        this.provider = options.provider;
        this.kind = options.kind;
        this.statusCode = options.statusCode;
        this.retryAfterMs = options.retryAfterMs;
        this.requestId = options.requestId;
        this.retryable = options.kind !== 'permanent';
    }
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
    typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;

const asNumber = (value: unknown): number | undefined => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim());
    return undefined;
};

const parseDurationMs = (value: unknown): number | undefined => {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
    if (typeof value !== 'string') return undefined;

    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;

    let total = 0;
    let matched = false;
    const pattern = /(\d+(?:\.\d+)?)\s*(ms|s|m|h)/gi;
    for (const match of trimmed.matchAll(pattern)) {
        const amount = Number(match[1]);
        const unit = match[2]?.toLowerCase();
        if (!Number.isFinite(amount) || !unit) continue;
        matched = true;
        if (unit === 'ms') total += amount;
        if (unit === 's') total += amount * 1000;
        if (unit === 'm') total += amount * 60_000;
        if (unit === 'h') total += amount * 3_600_000;
    }
    return matched ? Math.round(total) : undefined;
};

/** Extract a provider-supplied delay from headers or SDK error details. */
export const extractRetryAfterMs = (error: unknown, headers?: Headers): number | undefined => {
    const headerValue = headers?.get('retry-after') ?? headers?.get('x-ratelimit-reset-requests');
    const headerDelay = parseDurationMs(headerValue);
    if (headerDelay !== undefined) return headerDelay;

    const record = asRecord(error);
    if (!record) return undefined;

    const direct = parseDurationMs(record['retryDelay'] ?? record['retryAfter']);
    if (direct !== undefined) return direct;

    const details = record['details'];
    if (Array.isArray(details)) {
        for (const detail of details) {
            const detailRecord = asRecord(detail);
            const delay = parseDurationMs(detailRecord?.['retryDelay'] ?? detailRecord?.['retryAfter']);
            if (delay !== undefined) return delay;
        }
    }

    const nested = asRecord(record['error']);
    if (nested) return extractRetryAfterMs(nested);

    return undefined;
};

const extractStatus = (error: unknown): number | undefined => {
    const record = asRecord(error);
    if (!record) return undefined;

    return (
        asNumber(record['status']) ??
        asNumber(record['statusCode']) ??
        asNumber(record['code']) ??
        extractStatus(record['error']) ??
        extractStatus(record['response'])
    );
};

const extractRequestId = (error: unknown, headers?: Headers): string | undefined => {
    const headerId = headers?.get('x-request-id') ?? headers?.get('x-g-request-id');
    if (headerId) return headerId;

    const record = asRecord(error);
    if (!record) return undefined;
    const value = record['requestId'];
    if (typeof value === 'string') return value;
    return extractRequestId(record['error']);
};

const errorMessage = (error: unknown): string => {
    if (error instanceof Error) return error.message;
    const record = asRecord(error);
    if (typeof record?.['message'] === 'string') return record['message'];
    return String(error);
};

/**
 * Classify any raw provider/SDK/fetch error into the shared failure taxonomy.
 */
export const classifyAIError = (error: unknown, provider: string): AIProviderError => {
    if (error instanceof AIProviderError) return error;

    const status = extractStatus(error);
    const text = `${error instanceof Error ? error.name : ''} ${errorMessage(error)}`.toLowerCase();
    const retryAfterMs = extractRetryAfterMs(error);
    const requestId = extractRequestId(error);

    if (status === 401 || status === 403 || /\b(api key|unauthorized|forbidden|permission denied)\b/.test(text)) {
        return new AIProviderError({
            provider,
            kind: 'permanent',
            message: errorMessage(error),
            statusCode: status,
            requestId,
            cause: error,
        });
    }

    if (status === 429 || /(429|resource_exhausted|quota|rate.?limit|too many requests)/.test(text)) {
        const kind: AIErrorKind = /(rate.?limit|too many requests|429)/.test(text) && !/(quota|resource_exhausted)/.test(text)
            ? 'rate-limit'
            : 'quota';
        return new AIProviderError({
            provider,
            kind,
            message: errorMessage(error),
            statusCode: status,
            retryAfterMs,
            requestId,
            cause: error,
        });
    }

    if (
        (status !== undefined && status >= 500) ||
        /(econnreset|econnrefused|etimedout|timeout|socket hang up|temporarily unavailable|bad gateway|service unavailable)/.test(text)
    ) {
        return new AIProviderError({
            provider,
            kind: 'transient',
            message: errorMessage(error),
            statusCode: status,
            retryAfterMs,
            requestId,
            cause: error,
        });
    }

    return new AIProviderError({
        provider,
        kind: 'permanent',
        message: errorMessage(error),
        statusCode: status,
        retryAfterMs,
        requestId,
        cause: error,
    });
};

/** Convert a raw error and optional response headers into a typed provider error. */
export const toAIProviderError = (
    error: unknown,
    provider: string,
    headers?: Headers,
): AIProviderError => {
    if (error instanceof AIProviderError) return error;

    const classified = classifyAIError(error, provider);
    const retryAfterMs = classified.retryAfterMs ?? extractRetryAfterMs(error, headers);
    const requestId = classified.requestId ?? extractRequestId(error, headers);
    if (retryAfterMs === classified.retryAfterMs && requestId === classified.requestId) {
        return classified;
    }

    return new AIProviderError({
        provider: classified.provider,
        kind: classified.kind,
        message: classified.message,
        statusCode: classified.statusCode,
        retryAfterMs,
        requestId,
        cause: classified.cause,
    });
};
