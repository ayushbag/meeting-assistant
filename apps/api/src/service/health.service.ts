import { logger } from '@repo/logger';
import { diagnosticsRepository } from '@repo/db/repositories';
import { checkQdrantHealth } from '@repo/rag';
import { checkStorageHealth } from '@repo/storage';

import { getRedisConnection } from '../config/redis.config.js';
import { getStorageClient, storageBucket } from '../config/storage.config.js';

const READINESS_TIMEOUT_MS = 3_000;

type CheckName = 'database' | 'redis' | 'storage' | 'qdrant';

export interface HealthCheckResult {
    status: 'up' | 'down';
    latencyMs: number;
    error?: string;
}

export interface ReadinessResult {
    status: 'ready' | 'not_ready';
    checks: Record<CheckName, HealthCheckResult>;
}

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
    let timer: NodeJS.Timeout | undefined;

    try {
        return await Promise.race([
            promise,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(new Error('Health check timed out')), timeoutMs);
            }),
        ]);
    } finally {
        if (timer) clearTimeout(timer);
    }
};

const describeError = (error: unknown): string => {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return message.length > 300 ? `${message.slice(0, 297)}...` : message;
};

const runCheck = async (check: () => Promise<unknown>): Promise<HealthCheckResult> => {
    const startedAt = Date.now();

    try {
        await withTimeout(check(), READINESS_TIMEOUT_MS);
        return { status: 'up', latencyMs: Date.now() - startedAt };
    } catch (error) {
        return {
            status: 'down',
            latencyMs: Date.now() - startedAt,
            error: describeError(error),
        };
    }
};

export const getReadiness = async (requestId?: string): Promise<ReadinessResult> => {
    const [database, redis, storage, qdrant] = await Promise.all([
        runCheck(() => diagnosticsRepository.pingDatabase()),
        runCheck(() => getRedisConnection().ping()),
        runCheck(() => checkStorageHealth(getStorageClient(), storageBucket)),
        runCheck(() => checkQdrantHealth()),
    ]);

    const checks: Record<CheckName, HealthCheckResult> = {
        database,
        redis,
        storage,
        qdrant,
    };

    const failed = Object.entries(checks).filter(([, result]) => result.status === 'down');

    if (failed.length > 0) {
        logger.warn(
            {
                requestId,
                failedDependencies: failed.map(([name]) => name),
                errors: Object.fromEntries(failed.map(([name, result]) => [name, result.error])),
            },
            'Readiness check failed',
        );
    }

    return {
        status: failed.length === 0 ? 'ready' : 'not_ready',
        checks,
    };
};
