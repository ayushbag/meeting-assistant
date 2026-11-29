import { AIProviderError } from '../errors.js';
import { type ProviderBudgetGuard } from './budget-guard.js';
import { type ProviderCircuitBreaker } from './circuit-breaker.js';
import { RateLimitWaitExceededError, type ProviderRateLimiter } from './token-bucket.js';

export type ProviderGateReason =
    | 'circuit-open'
    | 'daily-requests-exhausted'
    | 'daily-audio-seconds-exhausted'
    | 'rate-limit-wait'
    | 'none';

export interface ProviderGateDecision {
    allowed: boolean;
    waitMs: number;
    reason: ProviderGateReason;
}

export interface ProviderGate {
    acquire(provider: string, audioSeconds?: number): Promise<ProviderGateDecision>;
    recordSuccess(provider: string): Promise<void>;
    recordFailure(provider: string, error: AIProviderError): Promise<void>;
}

export const createProviderGate = (
    limiter: ProviderRateLimiter,
    budgets: ProviderBudgetGuard,
    breaker: ProviderCircuitBreaker,
): ProviderGate => ({
    async acquire(provider, audioSeconds = 0) {
        if (!(await breaker.beforeCall(provider))) {
            return { allowed: false, waitMs: 0, reason: 'circuit-open' };
        }

        const requests = await budgets.consume(provider, 'daily-requests', 1);
        if (!requests.allowed) {
            return {
                allowed: false,
                waitMs: requests.retryAfterMs,
                reason: 'daily-requests-exhausted',
            };
        }

        if (audioSeconds > 0) {
            const audio = await budgets.consume(provider, 'daily-audio-seconds', audioSeconds);
            if (!audio.allowed) {
                return {
                    allowed: false,
                    waitMs: audio.retryAfterMs,
                    reason: 'daily-audio-seconds-exhausted',
                };
            }
        }

        try {
            const waitMs = await limiter.acquire(provider, { audioSeconds });
            return { allowed: true, waitMs, reason: 'none' };
        } catch (error) {
            if (error instanceof RateLimitWaitExceededError) {
                return {
                    allowed: false,
                    waitMs: error.waitMs,
                    reason: 'rate-limit-wait',
                };
            }
            throw error;
        }
    },

    async recordSuccess(provider) {
        await breaker.recordSuccess(provider);
    },

    async recordFailure(provider, error) {
        if (error.kind !== 'permanent') await breaker.recordFailure(provider);
    },
});
