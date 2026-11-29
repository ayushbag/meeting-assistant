import { Worker } from 'bullmq';
import { prisma } from '@repo/db';
import { logger } from '@repo/logger';
import {
    getAIWorker,
    getMaintenanceWorker,
    getMediaExtractionWorker,
} from './config/worker.config.js';
import { getRedisConnection } from './config/redis.config.js';
import { startMetricsReporter } from './services/metrics.service.js';

const jobCorrelation = (job: { data: unknown }): string | undefined => {
    const data = job.data as { attemptId?: string; correlationId?: string } | null;
    return data?.correlationId ?? data?.attemptId;
};

const registerWorkerEvents = (worker: Worker, label: string) => {
    worker.on('ready', () => {
        logger.info({ queue: label }, 'Worker is ready');
    });

    worker.on('active', (job) => {
        logger.info(
            {
                queue: label,
                jobId: job.id,
                correlationId: jobCorrelation(job),
                attempt: job.attemptsMade,
            },
            'Processing job',
        );
    });

    worker.on('completed', (job) => {
        logger.info(
            {
                queue: label,
                jobId: job.id,
                correlationId: jobCorrelation(job),
                attempt: job.attemptsMade,
                durationMs: Date.now() - job.timestamp,
            },
            'Completed job',
        );
    });

    worker.on('stalled', (jobId) => {
        logger.warn({ queue: label, jobId }, 'Job stalled');
    });

    worker.on('failed', (job, err) => {
        logger.error(
            {
                queue: label,
                jobId: job?.id,
                correlationId: job ? jobCorrelation(job) : undefined,
                attempt: job?.attemptsMade,
                err,
            },
            'Worker job failed',
        );
    });

    worker.on('error', (error) => {
        logger.error({ queue: label, err: error }, 'Worker error');
    });
};

// Media worker: CPU-bound ffmpeg extraction (concurrency 1-2).
const mediaWorker = getMediaExtractionWorker();
registerWorkerEvents(mediaWorker, 'media-extraction');

// AI worker: network-bound transcription + intelligence (high concurrency).
const aiWorker = getAIWorker();
registerWorkerEvents(aiWorker, 'ai-processing');

// Maintenance worker: owner-triggered retries and type rebuilds.
const maintenanceWorker = getMaintenanceWorker();
registerWorkerEvents(maintenanceWorker, 'meeting-maintenance');

const stopMetricsReporter = startMetricsReporter();
const workers = [mediaWorker, aiWorker, maintenanceWorker];
let shuttingDown = false;

const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down workers');

    try {
        await Promise.all(workers.map((worker) => worker.close()));
        stopMetricsReporter();
        await prisma.$disconnect();
        await getRedisConnection().quit();
        logger.info('Worker shutdown complete');
        process.exit(0);
    } catch (error) {
        logger.error({ err: error }, 'Worker shutdown failed');
        process.exit(1);
    }
};

process.on('SIGTERM', (signal) => void shutdown(signal));
process.on('SIGINT', (signal) => void shutdown(signal));

logger.info(
    { queues: workers.map((worker) => worker.name) },
    'Listening for media-extraction, ai-processing, and meeting-maintenance jobs',
);
