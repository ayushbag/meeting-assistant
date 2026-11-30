import type { Queue } from 'bullmq';

import { logger } from '@repo/logger';

const counters = new Map<string, number>();
let reporter: NodeJS.Timeout | undefined;
let queueReporter: NodeJS.Timeout | undefined;

const keyFor = (name: string, labels: Record<string, string | number>): string =>
    `${name}|${JSON.stringify(Object.fromEntries(Object.entries(labels).sort()))}`;

export const incrementMetric = (
    name: string,
    labels: Record<string, string | number> = {},
): void => {
    const key = keyFor(name, labels);
    counters.set(key, (counters.get(key) ?? 0) + 1);
};

/** Log counter deltas periodically so no metrics endpoint or dependency is needed. */
export const startMetricsReporter = (intervalMs = 60_000): (() => void) => {
    if (reporter) return () => undefined;

    reporter = setInterval(() => {
        if (counters.size === 0) return;

        for (const [key, count] of counters) {
            const separator = key.indexOf('|');
            const name = key.slice(0, separator);
            const labels = JSON.parse(key.slice(separator + 1)) as Record<string, string | number>;
            logger.info({ metric: name, labels, count }, 'Metric delta');
        }
        counters.clear();
    }, intervalMs);
    reporter.unref();

    return () => {
        if (!reporter) return;
        clearInterval(reporter);
        reporter = undefined;
    };
};

/** Log queue depth and throughput periodically without a metrics endpoint. */
export const startQueueMetricsReporter = (queues: Queue[], intervalMs = 60_000): (() => void) => {
    if (queueReporter) return () => undefined;

    const reportQueue = async (queue: Queue): Promise<void> => {
        try {
            const [counts, completed, failed] = await Promise.all([
                queue.getJobCounts(),
                queue.getMetrics('completed'),
                queue.getMetrics('failed'),
            ]);

            logger.info({ metric: 'queue_depth', queue: queue.name, counts }, 'Queue depth');
            logger.info(
                {
                    metric: 'queue_totals',
                    queue: queue.name,
                    completed: completed.count,
                    failed: failed.count,
                },
                'Queue totals',
            );
        } catch (error) {
            logger.warn({ queue: queue.name, err: error }, 'Queue metrics unavailable');
        }
    };

    queueReporter = setInterval(() => {
        void Promise.all(queues.map(reportQueue));
    }, intervalMs);
    queueReporter.unref();

    return () => {
        if (!queueReporter) return;
        clearInterval(queueReporter);
        queueReporter = undefined;
    };
};
