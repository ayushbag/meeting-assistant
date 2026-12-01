import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
    transcriptUpsert,
    participantUpsert,
    segmentDeleteMany,
    segmentCreateMany,
    transaction,
} = vi.hoisted(() => ({
    transcriptUpsert: vi.fn(),
    participantUpsert: vi.fn(),
    segmentDeleteMany: vi.fn(),
    segmentCreateMany: vi.fn(),
    transaction: vi.fn(),
}));

vi.mock('../packages/db/src/client.js', () => ({
    prisma: {
        transcript: { upsert: transcriptUpsert, findUnique: vi.fn() },
        participant: { upsert: participantUpsert },
        transcriptSegment: { deleteMany: segmentDeleteMany, createMany: segmentCreateMany },
        $transaction: transaction,
    },
}));

import { upsertTranscript } from '../packages/db/src/repositories/transcript.repository.js';

describe('transcript segment persistence', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        transcriptUpsert.mockResolvedValue({ id: 'transcript-1' });
        participantUpsert.mockResolvedValue({ id: 'participant-1' });
        segmentDeleteMany.mockResolvedValue({ count: 0 });
        segmentCreateMany.mockResolvedValue({ count: 0 });
        transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
            callback({
                transcript: { upsert: transcriptUpsert },
                participant: { upsert: participantUpsert },
                transcriptSegment: { deleteMany: segmentDeleteMany, createMany: segmentCreateMany },
            }),
        );
    });

    test('creates one participant per speaker and links timestamped segments', async () => {
        await upsertTranscript('meeting-1', 'transcript text', {
            provider: 'gemini',
            segments: [
                {
                    ordinal: 0,
                    startMs: 0,
                    endMs: 5000,
                    text: 'Namaste, aap kaise hain?',
                    speakerLabel: 'Speaker 1',
                    speakerId: 'Speaker 1',
                },
                {
                    ordinal: 1,
                    startMs: 5000,
                    endMs: 9000,
                    text: "Great, let's begin.",
                    speakerLabel: 'Speaker 1',
                    speakerId: 'Speaker 1',
                },
                {
                    ordinal: 2,
                    startMs: 9000,
                    endMs: 12000,
                    text: 'Main theek hoon.',
                    speakerLabel: 'Speaker 2',
                    speakerId: 'Speaker 2',
                },
            ],
        });

        expect(transaction).toHaveBeenCalledTimes(1);
        expect(transcriptUpsert).toHaveBeenCalledTimes(1);
        expect(participantUpsert).toHaveBeenCalledTimes(2);
        expect(participantUpsert).toHaveBeenCalledWith({
            where: { meetingId_speakerId: { meetingId: 'meeting-1', speakerId: 'Speaker 1' } },
            create: { meetingId: 'meeting-1', name: 'Speaker 1', speakerId: 'Speaker 1' },
            update: { name: 'Speaker 1' },
            select: { id: true },
        });
        expect(segmentDeleteMany).toHaveBeenCalledWith({ where: { transcriptId: 'transcript-1' } });
        expect(segmentCreateMany).toHaveBeenCalledWith({
            data: [
                {
                    transcriptId: 'transcript-1',
                    participantId: 'participant-1',
                    ordinal: 0,
                    startMs: 0,
                    endMs: 5000,
                    text: 'Namaste, aap kaise hain?',
                    speakerLabel: 'Speaker 1',
                },
                {
                    transcriptId: 'transcript-1',
                    participantId: 'participant-1',
                    ordinal: 1,
                    startMs: 5000,
                    endMs: 9000,
                    text: "Great, let's begin.",
                    speakerLabel: 'Speaker 1',
                },
                {
                    transcriptId: 'transcript-1',
                    participantId: 'participant-1',
                    ordinal: 2,
                    startMs: 9000,
                    endMs: 12000,
                    text: 'Main theek hoon.',
                    speakerLabel: 'Speaker 2',
                },
            ],
        });
    });

    test('clears stale segments when an empty segment list is persisted', async () => {
        await upsertTranscript('meeting-1', 'legacy transcript', { segments: [] });

        expect(segmentDeleteMany).toHaveBeenCalledWith({ where: { transcriptId: 'transcript-1' } });
        expect(segmentCreateMany).not.toHaveBeenCalled();
        expect(participantUpsert).not.toHaveBeenCalled();
    });
});
