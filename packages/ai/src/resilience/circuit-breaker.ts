import { type CircuitBreakerConfig, type ProviderResilienceConfig, type RedisLike } from './types.js';

export type CircuitState = 'closed' | 'open' | 'half-open';

type BreakerRecord = {
    state: CircuitState;
    failures: number;
    openedAt: number;
    successes: number;
    probes: number;
};

export interface ProviderCircuitBreaker {
    beforeCall(provider: string): Promise<boolean>;
    recordSuccess(provider: string): Promise<void>;
    recordFailure(provider: string): Promise<void>;
    getState(provider: string): Promise<CircuitState>;
}

export interface CircuitBreakerOptions {
    onStateChange?: (provider: string, from: CircuitState, to: CircuitState) => void;
}

const emptyRecord = (): BreakerRecord => ({
    state: 'closed',
    failures: 0,
    openedAt: 0,
    successes: 0,
    probes: 0,
});

const parseRecord = (value: string | null): BreakerRecord => {
    if (!value) return emptyRecord();
    try {
        const parsed = JSON.parse(value) as Partial<BreakerRecord>;
        return {
            state: parsed.state === 'open' || parsed.state === 'half-open' ? parsed.state : 'closed',
            failures: Number.isFinite(parsed.failures) ? Number(parsed.failures) : 0,
            openedAt: Number.isFinite(parsed.openedAt) ? Number(parsed.openedAt) : 0,
            successes: Number.isFinite(parsed.successes) ? Number(parsed.successes) : 0,
            probes: Number.isFinite(parsed.probes) ? Number(parsed.probes) : 0,
        };
    } catch {
        return emptyRecord();
    }
};

export const createProviderCircuitBreaker = (
    redis: RedisLike,
    configs: Record<string, ProviderResilienceConfig>,
    options: CircuitBreakerOptions = {},
): ProviderCircuitBreaker => {
    const keyFor = (provider: string): string =>
        `${configs[provider]?.keyPrefix ?? 'ai'}:${provider}:circuit`;

    const read = async (provider: string): Promise<BreakerRecord> =>
        parseRecord(await redis.get(keyFor(provider)));

    const write = async (provider: string, record: BreakerRecord): Promise<void> => {
        await redis.set(keyFor(provider), JSON.stringify(record));
    };

    const changeState = async (
        provider: string,
        record: BreakerRecord,
        next: CircuitState,
    ): Promise<void> => {
        const previous = record.state;
        record.state = next;
        await write(provider, record);
        if (previous !== next) options.onStateChange?.(provider, previous, next);
    };

    const configFor = (provider: string): CircuitBreakerConfig | null =>
        configs[provider]?.circuitBreaker ?? null;

    return {
        async getState(provider) {
            const config = configFor(provider);
            if (!config) return 'closed';
            const record = await read(provider);
            if (
                record.state === 'open' &&
                Date.now() - record.openedAt >= config.cooldownMs
            ) {
                await changeState(provider, record, 'half-open');
            }
            return record.state;
        },

        async beforeCall(provider) {
            const config = configFor(provider);
            if (!config) return true;

            const record = await read(provider);
            if (record.state === 'closed') return true;

            if (record.state === 'open') {
                if (Date.now() - record.openedAt < config.cooldownMs) return false;
                record.probes = 0;
                record.successes = 0;
                await changeState(provider, record, 'half-open');
                return true;
            }

            if (record.probes >= config.halfOpenProbes) return false;
            record.probes += 1;
            await write(provider, record);
            return true;
        },

        async recordSuccess(provider) {
            const config = configFor(provider);
            if (!config) return;
            const record = await read(provider);
            if (record.state === 'closed') {
                record.failures = 0;
                await write(provider, record);
                return;
            }

            record.successes += 1;
            if (record.successes >= config.successThreshold) {
                record.failures = 0;
                record.probes = 0;
                record.successes = 0;
                await changeState(provider, record, 'closed');
                return;
            }
            await write(provider, record);
        },

        async recordFailure(provider) {
            const config = configFor(provider);
            if (!config) return;
            const record = await read(provider);
            record.failures += 1;
            if (record.state === 'half-open' || record.failures >= config.failureThreshold) {
                record.openedAt = Date.now();
                record.probes = 0;
                record.successes = 0;
                await changeState(provider, record, 'open');
                return;
            }
            await write(provider, record);
        },
    };
};
