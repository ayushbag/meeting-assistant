import { numberFromRedis, sleep, type ProviderResilienceConfig, type RedisLike } from './types.js';

const TOKEN_BUCKET_SCRIPT = `
local now = redis.call('TIME')
local current = tonumber(now[1]) + tonumber(now[2]) / 1000000
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local cost = tonumber(ARGV[3])
local window = tonumber(ARGV[4])
local values = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(values[1])
local ts = tonumber(values[2])
if tokens == nil then tokens = capacity end
if ts == nil then ts = current end
tokens = math.min(capacity, tokens + (current - ts) * refill)
local wait = 0
if tokens >= cost then
  tokens = tokens - cost
else
  wait = math.ceil(((cost - tokens) / refill) * 1000)
end
redis.call('HMSET', KEYS[1], 'tokens', tokens, 'ts', current)
redis.call('PEXPIRE', KEYS[1], window)
return { wait, math.floor(tokens * 1000) }
`;

export class RateLimitWaitExceededError extends Error {
    readonly waitMs: number;

    constructor(provider: string, waitMs: number) {
        super(`${provider} rate limit wait exceeded: ${waitMs}ms`);
        this.name = 'RateLimitWaitExceededError';
        this.waitMs = waitMs;
    }
}

export interface AcquireOptions {
    audioSeconds?: number;
}

export interface ProviderRateLimiter {
    acquire(provider: string, options?: AcquireOptions): Promise<number>;
}

const parseResult = (value: unknown): [number, number] => {
    if (!Array.isArray(value)) return [0, 0];
    return [numberFromRedis(value[0]), numberFromRedis(value[1])];
};

export const createProviderRateLimiter = (
    redis: RedisLike,
    configs: Record<string, ProviderResilienceConfig>,
): ProviderRateLimiter => ({
    async acquire(provider, options = {}) {
        const config = configs[provider];
        if (!config) return 0;

        const audioSeconds = Math.max(0, options.audioSeconds ?? 0);
        const maxWaitMs =
            config.requestsPerMinute.maxWaitMs ??
            config.audioSecondsPerHour.maxWaitMs ??
            300_000;
        let totalWait = 0;

        const consume = async (suffix: string, cost: number, bucket: { capacity: number; refillPerSecond: number; windowMs: number }): Promise<void> => {
            const key = `${config.keyPrefix}:${provider}:${suffix}`;
            for (;;) {
                const result = parseResult(
                    await redis.eval(
                        TOKEN_BUCKET_SCRIPT,
                        1,
                        key,
                        bucket.capacity,
                        bucket.refillPerSecond,
                        cost,
                        bucket.windowMs,
                    ),
                );
                const wait = Math.max(0, result[0]);
                if (wait === 0) return;
                if (totalWait + wait > maxWaitMs) {
                    throw new RateLimitWaitExceededError(provider, totalWait + wait);
                }
                await sleep(wait);
                totalWait += wait;
            }
        };

        await consume('rpm', 1, config.requestsPerMinute);
        if (audioSeconds > 0) {
            await consume('ash', audioSeconds, config.audioSecondsPerHour);
        }

        return totalWait;
    },
});
