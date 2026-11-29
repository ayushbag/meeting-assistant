import { numberFromRedis, type BudgetConfig, type ProviderResilienceConfig, type RedisLike } from './types.js';

const BUDGET_SCRIPT = `
local current = tonumber(redis.call('INCRBYFLOAT', KEYS[1], ARGV[1]))
if current == tonumber(ARGV[1]) then
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
local ttl = redis.call('PTTL', KEYS[1])
if current > tonumber(ARGV[3]) then
  redis.call('INCRBYFLOAT', KEYS[1], -ARGV[1])
  return { 0, ttl }
end
return { 1, ttl }
`;

export type BudgetDimension = 'daily-requests' | 'daily-audio-seconds';

export interface BudgetDecision {
    allowed: boolean;
    retryAfterMs: number;
}

export interface ProviderBudgetGuard {
    consume(provider: string, dimension: BudgetDimension, amount?: number): Promise<BudgetDecision>;
}

const msUntilUtcMidnight = (): number => {
    const now = new Date();
    const midnight = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
    );
    return Math.max(1, midnight.getTime() - now.getTime());
};

const parseDecision = (value: unknown): BudgetDecision => {
    if (!Array.isArray(value)) return { allowed: true, retryAfterMs: 0 };
    const allowed = numberFromRedis(value[0]) === 1;
    const ttl = numberFromRedis(value[1]);
    return { allowed, retryAfterMs: allowed ? 0 : Math.max(1, ttl <= 0 ? 86_400_000 : ttl) };
};

export const createProviderBudgetGuard = (
    redis: RedisLike,
    configs: Record<string, ProviderResilienceConfig>,
): ProviderBudgetGuard => ({
    async consume(provider, dimension, amount = 1) {
        const config = configs[provider];
        if (!config) return { allowed: true, retryAfterMs: 0 };

        const budget: BudgetConfig =
            dimension === 'daily-requests'
                ? config.dailyRequests
                : config.dailyAudioSeconds;
        const key = `${config.keyPrefix}:${provider}:${dimension}`;
        return parseDecision(
            await redis.eval(BUDGET_SCRIPT, 1, key, amount, msUntilUtcMidnight(), budget.limit),
        );
    },
});
