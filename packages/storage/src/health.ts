import { HeadBucketCommand } from '@aws-sdk/client-s3';

import type { StorageClient } from './client.js';

/** Verify the configured bucket is reachable without exposing credentials. */
export const checkStorageHealth = async (client: StorageClient, bucket: string): Promise<void> => {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
};
