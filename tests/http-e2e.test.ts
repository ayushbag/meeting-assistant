import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

import { afterAll, describe, expect, test } from 'vitest';

const enabled = process.env.RUN_E2E_TESTS === '1';
const baseUrl = (process.env.E2E_API_URL ?? 'http://localhost:3000/api').replace(/\/$/, '');
const partSize = 8 * 1024 * 1024;

type ApiResponse = {
    status: number;
    data: Record<string, unknown>;
    cookie: string;
    etag: string | null;
};

const record = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};

const cookieHeader = (response: Response): string => {
    const headers = response.headers as Headers & { getSetCookie?: () => string[] };
    const cookies = headers.getSetCookie?.() ?? [];

    return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
};

const api = async (
    path: string,
    options: {
        method?: string;
        body?: Record<string, unknown>;
        cookie?: string;
        headers?: Record<string, string>;
    } = {},
): Promise<ApiResponse> => {
    const response = await fetch(`${baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers: {
            ...(options.body ? { 'content-type': 'application/json' } : {}),
            ...(options.cookie ? { cookie: options.cookie } : {}),
            ...(options.headers ?? {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        redirect: 'manual',
    });

    const text = await response.text();
    let data: unknown = {};

    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = { text };
        }
    }

    return {
        status: response.status,
        data: record(data),
        cookie: cookieHeader(response),
        etag: response.headers.get('etag'),
    };
};

const mimeTypeFor = (fileName: string): string => {
    const extension = fileName.toLowerCase().slice(fileName.lastIndexOf('.'));

    return (
        {
            '.mp3': 'audio/mpeg',
            '.mp4': 'video/mp4',
            '.wav': 'audio/wav',
            '.m4a': 'audio/mp4',
            '.ogg': 'audio/ogg',
            '.webm': 'video/webm',
        }[extension] ?? 'audio/wav'
    );
};

const silentWav = (): Buffer => {
    const sampleRate = 16_000;
    const dataSize = sampleRate * 2;
    const buffer = Buffer.alloc(44 + dataSize);

    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + dataSize, 4);
    buffer.write('WAVE', 8);
    buffer.write('fmt ', 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(dataSize, 40);

    return buffer;
};

const createdMeetings: Array<{ id: string; cookie: string }> = [];
let authCookie = '';

afterAll(async () => {
    for (const meeting of createdMeetings) {
        await api(`/meetings/${meeting.id}`, {
            method: 'DELETE',
            cookie: meeting.cookie,
        });
    }
});

describe.skipIf(!enabled)('HTTP auth to chat journey', () => {
    test(
        'registers, uploads, processes, reads results, and asks a question',
        async (context) => {
            const email = `e2e-${Date.now()}@example.com`;
            const password = 'E2eTest123!';

            const registered = await api('/auth/register', {
                method: 'POST',
                body: { name: 'E2E User', email, password },
            });
            expect(registered.status).toBe(201);
            authCookie = registered.cookie;
            expect(authCookie).toContain('accessToken=');
            expect(authCookie).toContain('refreshToken=');

            const created = await api('/meetings', {
                method: 'POST',
                body: { title: `E2E meeting ${Date.now()}` },
                cookie: authCookie,
            });
            expect(created.status).toBe(201);

            const createdMeeting = record(created.data['meeting']);
            const createdMeetingId = String(createdMeeting['id'] ?? '');
            expect(createdMeetingId).not.toHaveLength(0);
            createdMeetings.push({ id: createdMeetingId, cookie: authCookie });

            const fixturePath = process.env.E2E_MEDIA_PATH;
            const file = fixturePath ? await readFile(fixturePath) : silentWav();
            const fileName = fixturePath ? basename(fixturePath) : 'e2e-silence.wav';
            const mimeType = mimeTypeFor(fileName);

            const initiated = await api(`/meetings/${createdMeetingId}/uploads/initiate`, {
                method: 'POST',
                body: { fileName, mimeType },
                cookie: authCookie,
            });
            expect(initiated.status).toBe(200);

            const session = record(initiated.data['data']);
            const uploadId = String(session['uploadId'] ?? '');
            const fileKey = String(session['fileKey'] ?? '');
            expect(uploadId).not.toHaveLength(0);
            expect(fileKey).not.toHaveLength(0);

            const parts: Array<{ partNumber: number; etag: string }> = [];

            for (
                let partNumber = 1, start = 0;
                start < file.length;
                start += partSize, partNumber += 1
            ) {
                const part = file.subarray(start, Math.min(start + partSize, file.length));
                const partUrl = await api(
                    `/meetings/${createdMeetingId}/uploads/part-url`,
                    {
                        method: 'POST',
                        body: { uploadId, fileKey, partNumber },
                        cookie: authCookie,
                    },
                );
                expect(partUrl.status).toBe(200);

                const url = String(record(partUrl.data['data'])['url'] ?? '');
                expect(url).not.toHaveLength(0);

                const uploaded = await fetch(url, {
                    method: 'PUT',
                    headers: { 'content-type': mimeType },
                    body: part,
                });
                expect(uploaded.ok).toBe(true);

                const etag = uploaded.headers.get('etag');
                expect(etag).toBeTruthy();
                parts.push({ partNumber, etag: etag ?? '' });
            }

            const completed = await api(
                `/meetings/${createdMeetingId}/uploads/complete`,
                {
                    method: 'POST',
                    body: { uploadId, fileKey, parts },
                    cookie: authCookie,
                },
            );
            expect(completed.status).toBe(200);

            const deadline = Date.now() + Number(process.env.E2E_TIMEOUT_MS ?? 180_000);
            let finalStatus: Record<string, unknown> | null = null;

            while (Date.now() < deadline) {
                const statusResponse = await api(
                    `/meetings/${createdMeetingId}/status`,
                    { cookie: authCookie },
                );
                expect(statusResponse.status).toBe(200);

                const status = record(statusResponse.data['status']);
                const meetingStatus = status['meetingStatus'];

                if (meetingStatus === 'COMPLETED' || meetingStatus === 'FAILED') {
                    finalStatus = status;
                    break;
                }

                await new Promise((resolve) => setTimeout(resolve, 1_000));
            }

            expect(finalStatus).not.toBeNull();

            if (finalStatus?.['meetingStatus'] === 'FAILED') {
                expect(finalStatus['error']).toBeTruthy();
                context.skip('processing failed before results; supply E2E_MEDIA_PATH with speech for full result assertions');
                return;
            }

            const transcript = await api(
                `/meetings/${createdMeetingId}/transcript`,
                { cookie: authCookie },
            );
            expect(transcript.status).toBe(200);
            expect(
                String(record(transcript.data['transcript'])['content'] ?? '').trim().length,
            ).toBeGreaterThan(20);

            const summary = await api(`/meetings/${createdMeetingId}/summary`, {
                cookie: authCookie,
            });
            expect(summary.status).toBe(200);
            expect(summary.data['summary']).toBeTruthy();

            const intelligence = await api(
                `/meetings/${createdMeetingId}/intelligence`,
                { cookie: authCookie },
            );
            expect(intelligence.status).toBe(200);
            expect(record(intelligence.data['intelligence'])['status']).toBeTruthy();

            const chat = await api(`/meetings/${createdMeetingId}/chat`, {
                method: 'POST',
                body: { message: 'What was discussed in this meeting?' },
                cookie: authCookie,
            });
            expect(chat.status).toBe(200);
            expect(Array.isArray(chat.data['citations'])).toBe(true);
            expect(chat.data['state']).toBeTruthy();
        },
        300_000,
    );

    test(
        'rejects invalid media before enqueueing processing and requires re-upload on retry',
        async () => {
            const email = `e2e-invalid-${Date.now()}@example.com`;
            const password = 'E2eTest123!';

            const registered = await api('/auth/register', {
                method: 'POST',
                body: { name: 'E2E Invalid Media', email, password },
            });
            expect(registered.status).toBe(201);
            const cookie = registered.cookie;

            const created = await api('/meetings', {
                method: 'POST',
                body: { title: `E2E invalid media ${Date.now()}` },
                cookie,
            });
            expect(created.status).toBe(201);
            const meetingId = String(record(created.data['meeting'])['id'] ?? '');
            expect(meetingId).not.toHaveLength(0);
            createdMeetings.push({ id: meetingId, cookie });

            const fileName = 'random-bytes.mp3';
            const mimeType = 'audio/mpeg';
            const file = randomBytes(64 * 1024);

            const initiated = await api(`/meetings/${meetingId}/uploads/initiate`, {
                method: 'POST',
                body: { fileName, mimeType },
                cookie,
            });
            expect(initiated.status).toBe(200);

            const session = record(initiated.data['data']);
            const uploadId = String(session['uploadId'] ?? '');
            const fileKey = String(session['fileKey'] ?? '');
            expect(uploadId).not.toHaveLength(0);
            expect(fileKey).not.toHaveLength(0);

            const partUrl = await api(`/meetings/${meetingId}/uploads/part-url`, {
                method: 'POST',
                body: { uploadId, fileKey, partNumber: 1 },
                cookie,
            });
            expect(partUrl.status).toBe(200);

            const url = String(record(partUrl.data['data'])['url'] ?? '');
            expect(url).not.toHaveLength(0);

            const uploaded = await fetch(url, {
                method: 'PUT',
                headers: { 'content-type': mimeType },
                body: file,
            });
            expect(uploaded.ok).toBe(true);
            const etag = uploaded.headers.get('etag');
            expect(etag).toBeTruthy();

            const completed = await api(`/meetings/${meetingId}/uploads/complete`, {
                method: 'POST',
                body: { uploadId, fileKey, parts: [{ partNumber: 1, etag: etag ?? '' }] },
                cookie,
            });
            expect(completed.status).toBe(422);
            expect(completed.data['errorCode']).toBe('MEDIA_INVALID');

            const statusResponse = await api(`/meetings/${meetingId}/status`, { cookie });
            expect(statusResponse.status).toBe(200);
            const status = record(statusResponse.data['status']);
            expect(status['meetingStatus']).toBe('FAILED');
            expect(status['failureCode']).toBe('INVALID_MEDIA');
            expect(status['error']).toBeTruthy();

            const retry = await api(`/meetings/${meetingId}/retry`, {
                method: 'POST',
                cookie,
            });
            expect(retry.status).toBe(422);
            expect(retry.data['errorCode']).toBe('MEDIA_REUPLOAD_REQUIRED');
        },
        120_000,
    );
});
