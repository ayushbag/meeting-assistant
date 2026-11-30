import 'dotenv/config';

import { disconnectPrisma } from '@repo/db';
import { logger } from '@repo/logger';

import { app } from './app.js';
import { env } from './config/app.config.js';
import { closeApiQueues } from './config/queue.config.js';
import { closeRedisConnection } from './config/redis.config.js';

const PORT = env.PORT;
const SHUTDOWN_TIMEOUT_MS = 30_000;

const server = app.listen(PORT, () => {
    logger.info({ port: PORT }, 'Server running');
});

let shuttingDown = false;

/**
 * Stop accepting HTTP work first, then close queue producers, Redis, and Prisma.
 * Active requests are allowed to finish before the process exits.
 */
const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down API');

    const forceExit = setTimeout(() => {
        logger.error({ signal }, 'API shutdown timed out; forcing exit');
        process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    try {
        await new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeIdleConnections?.();
        });

        await closeApiQueues();
        await closeRedisConnection();
        await disconnectPrisma();

        clearTimeout(forceExit);
        logger.info('API shutdown complete');
        process.exit(0);
    } catch (error) {
        clearTimeout(forceExit);
        logger.error({ err: error }, 'API shutdown failed');
        process.exit(1);
    }
};

process.on('SIGTERM', (signal) => void shutdown(signal));
process.on('SIGINT', (signal) => void shutdown(signal));
// Windows sends SIGBREAK for Ctrl+Break because SIGTERM is not portable there.
process.on('SIGBREAK', (signal) => void shutdown(signal));
