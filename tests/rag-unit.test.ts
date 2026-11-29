import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../packages/rag/src/embeddings.js', () => ({
    embedText: vi.fn(async () => [0.1, 0.2, 0.3]),
}));

vi.mock('../packages/rag/src/qdrant.js', () => ({
    qdrantClient: { query: vi.fn() },
    ensureQdrantCollection: vi.fn(async () => undefined),
}));

import { chunkTranscript } from '../packages/rag/src/chunker.js';
import { embedText } from '../packages/rag/src/embeddings.js';
import { qdrantClient } from '../packages/rag/src/qdrant.js';
import { retrieveDocuments } from '../packages/rag/src/retriever.js';

describe('chunkTranscript', () => {
    test('keeps speaker boundaries and chunk metadata', () => {
        const chunks = chunkTranscript(
            'meeting-1',
            'Speaker 1: Hello.\nSpeaker 2: Hi there.',
        );

        expect(chunks).toHaveLength(1);
        expect(chunks[0]).toMatchObject({
            id: 'meeting-1:transcript:0',
            meetingId: 'meeting-1',
            sourceType: 'transcript',
            content: 'Speaker 1: Hello.\nSpeaker 2: Hi there.',
            metadata: {
                chunkIndex: 0,
                startSpeaker: 'Speaker 1',
                endSpeaker: 'Speaker 2',
            },
        });
    });

    test('splits long transcripts into uniquely identified chunks', () => {
        const line = 'Speaker 1: ' + 'x'.repeat(60);
        const chunks = chunkTranscript('meeting-2', Array(80).fill(line).join('\n'));

        expect(chunks.length).toBeGreaterThan(1);
        expect(new Set(chunks.map((chunk) => chunk.id)).size).toBe(chunks.length);
        expect(chunks.at(-1)?.metadata.chunkIndex).toBe(chunks.length - 1);
    });
});

describe('retrieveDocuments', () => {
    beforeEach(() => {
        vi.mocked(embedText).mockClear();
        vi.mocked(qdrantClient.query).mockReset();
    });

    test('filters low-score points and maps payload metadata', async () => {
        vi.mocked(qdrantClient.query).mockResolvedValue({
            points: [
                {
                    id: 'high',
                    score: 0.91,
                    payload: {
                        documentId: 'doc-1',
                        meetingId: 'meeting-1',
                        sourceType: 'transcript',
                        content: 'We will ship Friday.',
                        metadata: { chunkIndex: 3 },
                    },
                },
                {
                    id: 'low',
                    score: 0.1,
                    payload: {
                        documentId: 'doc-2',
                        meetingId: 'meeting-1',
                        sourceType: 'transcript',
                        content: 'Low relevance.',
                        metadata: {},
                    },
                },
            ],
        } as never);

        const results = await retrieveDocuments('meeting-1', 'When do we ship?');

        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({
            score: 0.91,
            document: {
                id: 'doc-1',
                meetingId: 'meeting-1',
                sourceType: 'transcript',
                content: 'We will ship Friday.',
                metadata: { chunkIndex: 3 },
            },
        });
        expect(embedText).toHaveBeenCalledWith('When do we ship?');
        expect(qdrantClient.query).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                filter: {
                    must: [{ key: 'meetingId', match: { value: 'meeting-1' } }],
                },
            }),
        );
    });

    test('rejects malformed payloads', async () => {
        vi.mocked(qdrantClient.query).mockResolvedValue({
            points: [{ id: 'bad', score: 0.99, payload: { content: 'Missing ids' } }],
        } as never);

        await expect(retrieveDocuments('meeting-1', 'question')).resolves.toEqual([]);
    });
});
