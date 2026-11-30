import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { downloadRecording } from '@repo/storage';

import { env } from '../config/app.config.js';
import { getStorageClient } from '../config/storage.config.js';

export type TempMediaFile = {
    filePath: string;
    cleanup: () => Promise<void>;
};

/**
 * Streams a completed object to an isolated temp directory so validation never
 * buffers a large upload in memory. Callers must always invoke cleanup.
 */
export const downloadRecordingToTemp = async (fileKey: string): Promise<TempMediaFile> => {
    const directory = await mkdtemp(join(tmpdir(), 'meetinglens-upload-'));
    const filePath = join(directory, 'recording');

    try {
        const result = await downloadRecording({
            client: getStorageClient(),
            bucket: env.S3_BUCKET_NAME,
            fileKey,
        });

        if (!result.body) {
            throw new Error('Object body is empty');
        }

        await pipeline(result.body as Readable, createWriteStream(filePath));

        return {
            filePath,
            cleanup: () => rm(directory, { recursive: true, force: true }),
        };
    } catch (error) {
        await rm(directory, { recursive: true, force: true });
        throw error;
    }
};
