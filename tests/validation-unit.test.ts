import { expect, test } from 'vitest';

import {
    initiateMultipartUploadSchema,
    listMeetingsQuerySchema,
    sendChatMessageSchema,
} from '../apps/api/src/validation/meeting.validation.js';

test('initiateMultipartUploadSchema rejects unsupported extensions and MIME types', () => {
    expect(
        initiateMultipartUploadSchema.safeParse({
            fileName: 'malware.exe',
            mimeType: 'audio/mpeg',
        }).success,
    ).toBe(false);

    expect(
        initiateMultipartUploadSchema.safeParse({
            fileName: 'meeting.mp3',
            mimeType: 'application/x-msdownload',
        }).success,
    ).toBe(false);
});

test('initiateMultipartUploadSchema accepts audio and video uploads', () => {
    expect(
        initiateMultipartUploadSchema.safeParse({
            fileName: 'meeting.mp3',
            mimeType: 'audio/mpeg',
        }).success,
    ).toBe(true);

    expect(
        initiateMultipartUploadSchema.safeParse({
            fileName: 'meeting.mp4',
            mimeType: 'video/mp4',
        }).success,
    ).toBe(true);
});

test('sendChatMessageSchema enforces a bounded non-empty message', () => {
    expect(sendChatMessageSchema.safeParse({ message: '   ' }).success).toBe(false);
    expect(sendChatMessageSchema.safeParse({ message: 'x'.repeat(4001) }).success).toBe(
        false,
    );
    expect(sendChatMessageSchema.safeParse({ message: 'Budget?' }).success).toBe(true);
});

test('listMeetingsQuerySchema applies safe defaults', () => {
    const parsed = listMeetingsQuerySchema.parse({});

    expect(parsed).toMatchObject({
        page: 1,
        limit: 20,
        sort: 'createdAt',
        order: 'desc',
    });
    expect(listMeetingsQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
});
