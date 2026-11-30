import { PutObjectTaggingCommand } from '@aws-sdk/client-s3';

import type { TagRecordingInput, TagRecordingResult } from '../types.js';

/** Applies lifecycle/operational tags without changing the object bytes. */
export const tagRecording = async ({
    client,
    bucket,
    fileKey,
    tags,
}: TagRecordingInput): Promise<TagRecordingResult> => {
    await client.send(
        new PutObjectTaggingCommand({
            Bucket: bucket,
            Key: fileKey,
            Tagging: {
                TagSet: Object.entries(tags).map(([Key, Value]) => ({ Key, Value })),
            },
        }),
    );

    return { fileKey, tagged: true };
};
