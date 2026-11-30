import { Queue, Worker } from 'bullmq';
import { closeQueues, QUEUE_NAMES } from '@repo/queue';
import { disconnectPrisma } from '@repo/db';
import { logger } from '@repo/logger';
import {
    getAIWorker,
    getMaintenanceWorker,
    getMediaExtractionWorker,
} from './config/worker.config.js';
import { closeRedisConnection, getRedisConnection } from './config/redis.config.js';
import {
    incrementMetric,
    startMetricsReporter,
    startQueueMetricsReporter,
} from './services/metrics.service.js';

const jobTrace = (job: { data: unknown }): { correlationId?: string; requestId?: string } => {
    const data = job.data as {
        attemptId?: string;
        correlationId?: string;
        requestId?: string;
    } | null;

    return {
        correlationId: data?.correlationId ?? data?.attemptId,
        requestId: data?.requestId ?? data?.correlationId ?? data?.attemptId,
    };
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
                ...jobTrace(job),
                attempt: job.attemptsMade,
            },
            'Processing job',
        );
    });

    worker.on('completed', (job) => {
        const durationMs = Date.now() - job.timestamp;

        incrementMetric('job_completed', { queue: label });
        logger.info(
            {
                metric: 'job_duration_ms',
                queue: label,
                jobId: job.id,
                ...jobTrace(job),
                attempt: job.attemptsMade,
                durationMs,
            },
            'Completed job',
        );
    });

    worker.on('stalled', (jobId) => {
        incrementMetric('job_stalled', { queue: label });
        logger.warn({ queue: label, jobId }, 'Job stalled');
    });

    worker.on('failed', (job, err) => {
        incrementMetric('job_failed', { queue: label });
        logger.error(
            {
                queue: label,
                jobId: job?.id,
                ...(job ? jobTrace(job) : {}),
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

const metricQueues = Object.values(QUEUE_NAMES).map(
    (name) => new Queue(name, { connection: getRedisConnection() }),
);
const stopMetricsReporter = startMetricsReporter();
const stopQueueMetricsReporter = startQueueMetricsReporter(metricQueues);
const workers = [mediaWorker, aiWorker, maintenanceWorker];
let shuttingDown = false;

const SHUTDOWN_TIMEOUT_MS = 120_000;

const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down workers');

    // Jobs can outlive a normal deploy window; force-exit only as a last resort
    // so a hung dependency cannot keep the process alive forever.
    const forceExit = setTimeout(() => {
        logger.error({ signal }, 'Worker shutdown timed out; forcing exit');
        process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    try {
        // Worker.close() stops taking new jobs and waits for active jobs to finish.
        await Promise.all(workers.map((worker) => worker.close()));
        stopMetricsReporter();
        stopQueueMetricsReporter();
        await closeQueues(metricQueues);
        await disconnectPrisma();
        await closeRedisConnection();
        clearTimeout(forceExit);
        logger.info('Worker shutdown complete');
        process.exit(0);
    } catch (error) {
        clearTimeout(forceExit);
        logger.error({ err: error }, 'Worker shutdown failed');
        process.exit(1);
    }
};

process.on('SIGTERM', (signal) => void shutdown(signal));
process.on('SIGINT', (signal) => void shutdown(signal));
// Windows sends SIGBREAK for Ctrl+Break because SIGTERM is not portable there.
process.on('SIGBREAK', (signal) => void shutdown(signal));

logger.info(
    { queues: workers.map((worker) => worker.name) },
    'Listening for media-extraction, ai-processing, and meeting-maintenance jobs',
);
