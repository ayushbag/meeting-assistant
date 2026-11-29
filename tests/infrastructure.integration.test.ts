import { afterAll, describe, expect, test } from 'vitest';

import { prisma } from '../packages/db/src/client.js';
import { createRedisConnection } from '../packages/redis/src/client.js';

const enabled = process.env.RUN_INTEGRATION_TESTS === '1';
const redis = enabled
    ? createRedisConnection({
          url: process.env.REDIS_URL ?? 'redis://localhost:6379',
          maxRetriesPerRequest: 1,
      })
    : null;

afterAll(async () => {
    await prisma.$disconnect();
    if (redis) {
        await redis.quit();
    }
});

describe.skipIf(!enabled)('local infrastructure integration', () => {
    test('Postgres answers a raw query', async () => {
        const rows = await prisma.$queryRaw<Array<{ ok: number }>>`SELECT 1 AS ok`;
        expect(rows[0]?.ok).toBe(1);
    });

    test('Redis answers PING', async () => {
        expect(await redis?.ping()).toBe('PONG');
    });

    test('MinIO health endpoint is reachable', async () => {
        const endpoint = (process.env.S3_ENDPOINT ?? 'http://localhost:9000').replace(
            /\/$/,
            '',
        );
        const response = await fetch(`${endpoint}/minio/health/live`);

        expect(response.ok).toBe(true);
    });

    test('Qdrant health endpoint is reachable', async () => {
        const endpoint = (process.env.QDRANT_URL ?? 'http://localhost:6333').replace(
            /\/$/,
            '',
        );
        const response = await fetch(`${endpoint}/healthz`);

        expect(response.ok).toBe(true);
    });
});
