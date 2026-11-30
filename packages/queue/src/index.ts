import type { Queue } from 'bullmq';

export * from './queue-names.js';
export * from './job-types.js';
export * from './types.js';
export * from './queues/media-extraction.queue.js';
export * from './queues/ai-processing.queue.js';
export * from './queues/maintenance.queue.js';
export * from './job-names.js';

/** Close all provided queue instances during shutdown. */
export const closeQueues = async (queues: Array<Queue | undefined>): Promise<void> => {
    await Promise.all(
        queues.filter((queue): queue is Queue => Boolean(queue)).map((queue) => queue.close()),
    );
};
