/** Minimal Redis surface required by AI resilience helpers. */
export interface RedisLike {
    eval(script: string, numKeys: number, ...args: unknown[]): Promise<unknown>;
    get(key: string): Promise<string | null>;
    set(key: string, value: string, ...args: unknown[]): Promise<unknown>;
    del(...keys: string[]): Promise<number>;
    pttl(key: string): Promise<number>;
}

export interface RateLimitConfig {
    capacity: number;
    refillPerSecond: number;
    windowMs: number;
    maxWaitMs?: number;
}

export interface BudgetConfig {
    limit: number;
    windowMs: number;
}

export interface CircuitBreakerConfig {
    failureThreshold: number;
    cooldownMs: number;
    halfOpenProbes: number;
    successThreshold: number;
}

export interface ProviderResilienceConfig {
    keyPrefix: string;
    requestsPerMinute: RateLimitConfig;
    audioSecondsPerHour: RateLimitConfig;
    dailyRequests: BudgetConfig;
    dailyAudioSeconds: BudgetConfig;
    circuitBreaker: CircuitBreakerConfig;
}

export const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, ms);
    });

export const numberFromRedis = (value: unknown): number => {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};
