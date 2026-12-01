import { beforeEach, describe, expect, test, vi } from 'vitest';

const { generateText } = vi.hoisted(() => ({ generateText: vi.fn() }));

vi.mock('../packages/rag/src/config.js', () => ({
    ai: { text: { generateText } },
    retrievalConfig: { topK: 5, scoreThreshold: 0.35 },
    qdrantConfig: { collection: 'test-collection' },
}));

vi.mock('../packages/rag/src/embeddings.js', () => ({
    embedText: vi.fn(async () => [0.1, 0.2, 0.3]),
}));

vi.mock('../packages/rag/src/qdrant.js', () => ({
    qdrantClient: { query: vi.fn(), scroll: vi.fn() },
    ensureQdrantCollection: vi.fn(async () => undefined),
}));

import { generateRagAnswer } from '../packages/rag/src/answerer.js';
import { chunkTranscript } from '../packages/rag/src/chunker.js';
import { embedText } from '../packages/rag/src/embeddings.js';
import { qdrantClient } from '../packages/rag/src/qdrant.js';
import { retrieveDocuments, searchDocuments } from '../packages/rag/src/retriever.js';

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

    test('uses persisted segments for timestamped chunk anchors', () => {
        const chunks = chunkTranscript('meeting-1', 'legacy transcript text', [
            {
                id: 'segment-1',
                ordinal: 0,
                startMs: 5000,
                endMs: 9000,
                text: 'Hello.',
                speakerLabel: 'Speaker 1',
            },
            {
                id: 'segment-2',
                ordinal: 1,
                startMs: 9000,
                endMs: 12000,
                text: 'Hi there.',
                speakerLabel: 'Speaker 2',
            },
        ]);

        expect(chunks).toHaveLength(1);
        expect(chunks[0]).toMatchObject({
            content: 'Speaker 1: Hello.\nSpeaker 2: Hi there.',
            metadata: {
                segmentId: 'segment-1',
                startMs: 5000,
                endMs: 12000,
                speakerLabel: 'Speaker 1',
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

describe('generateRagAnswer', () => {
    beforeEach(() => {
        generateText.mockReset();
    });

    test('copies transcript anchors into citations', async () => {
        generateText.mockResolvedValue({ text: 'We ship Friday. [Source 1]' });

        const response = await generateRagAnswer({
            question: 'When do we ship?',
            documents: [
                {
                    document: {
                        id: 'doc-1',
                        meetingId: 'meeting-1',
                        sourceType: 'important_moment',
                        content: 'We ship Friday.',
                        metadata: {
                            quote: 'We ship Friday.',
                            segmentId: 'segment-1',
                            startMs: 5000,
                            endMs: 9000,
                            speakerLabel: 'Speaker 1',
                        },
                    },
                    score: 0.91,
                },
            ],
        });

        expect(response.state).toBe('answered');
        expect(response.citations[0]).toMatchObject({
            documentId: 'doc-1',
            segmentId: 'segment-1',
            startMs: 5000,
            endMs: 9000,
            speakerLabel: 'Speaker 1',
        });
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

describe('searchDocuments', () => {
    const payload = (
        documentId: string,
        meetingId: string,
        content: string,
    ) => ({
        documentId,
        meetingId,
        sourceType: 'important_moment',
        content,
        metadata: {},
    });

    beforeEach(() => {
        vi.mocked(embedText).mockClear();
        vi.mocked(qdrantClient.query).mockReset();
        vi.mocked(qdrantClient.scroll).mockReset();
    });

    test('fuses dense and lexical candidates, dedupes, and caps per meeting', async () => {
        vi.mocked(qdrantClient.query).mockResolvedValue({
            points: [
                { id: 'a', score: 0.9, payload: payload('doc-a', 'meeting-1', 'Ship Friday') },
                {
                    id: 'b',
                    score: 0.8,
                    payload: payload('doc-b', 'meeting-1', 'Ship Friday soon'),
                },
                {
                    id: 'c',
                    score: 0.7,
                    payload: payload('doc-c', 'meeting-2', 'Ship Friday budget approved'),
                },
            ],
        } as never);
        vi.mocked(qdrantClient.scroll).mockResolvedValue({
            points: [
                {
                    id: 'c',
                    payload: payload('doc-c', 'meeting-2', 'Ship Friday budget approved'),
                },
                {
                    id: 'd',
                    payload: payload('doc-d', 'meeting-2', 'Ship Friday confirmed'),
                },
            ],
            next_page_offset: null,
        } as never);

        const results = await searchDocuments('Ship Friday', {
            meetingIds: ['meeting-1', 'meeting-2'],
            perMeetingLimit: 1,
        });

        expect(results.map((hit) => hit.document.id)).toEqual(['doc-c', 'doc-a']);
        expect(results[0]?.matchedBy).toEqual(['vector', 'lexical']);
        expect(results[0]?.denseScore).toBe(0.7);
        expect(results[1]?.matchedBy).toEqual(['vector']);
        expect(qdrantClient.query).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                filter: {
                    must: [{ key: 'meetingId', match: { any: ['meeting-1', 'meeting-2'] } }],
                },
            }),
        );
        expect(qdrantClient.scroll).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({
                filter: {
                    must: [
                        { key: 'meetingId', match: { any: ['meeting-1', 'meeting-2'] } },
                        { key: 'content', match: { text_any: 'Ship Friday' } },
                    ],
                },
            }),
        );
    });

    test('drops foreign meetings even if Qdrant returns them', async () => {
        vi.mocked(qdrantClient.query).mockResolvedValue({
            points: [
                {
                    id: 'foreign',
                    score: 0.99,
                    payload: payload('doc-foreign', 'meeting-foreign', 'Secret plan'),
                },
            ],
        } as never);
        vi.mocked(qdrantClient.scroll).mockResolvedValue({
            points: [],
            next_page_offset: null,
        } as never);

        const results = await searchDocuments('plan', {
            meetingIds: ['meeting-1'],
        });

        expect(results).toEqual([]);
    });

    test('returns nothing for an empty owner scope', async () => {
        await expect(
            searchDocuments('anything', { meetingIds: [] }),
        ).resolves.toEqual([]);
        expect(qdrantClient.query).not.toHaveBeenCalled();
        expect(qdrantClient.scroll).not.toHaveBeenCalled();
    });

    test('batches large owner scopes so filters stay bounded', async () => {
        const meetingIds = Array.from({ length: 105 }, (_, index) => `meeting-${index}`);
        vi.mocked(qdrantClient.query).mockResolvedValue({ points: [] } as never);
        vi.mocked(qdrantClient.scroll).mockResolvedValue({
            points: [],
            next_page_offset: null,
        } as never);

        await searchDocuments('anything', { meetingIds });

        expect(qdrantClient.query).toHaveBeenCalledTimes(2);
        expect(qdrantClient.scroll).toHaveBeenCalledTimes(2);
        const batchSizes = vi
            .mocked(qdrantClient.query)
            .mock.calls.map(([, args]) => (args.filter?.must?.[0] as { match: { any: string[] } }).match.any.length);
        expect(batchSizes).toEqual([100, 5]);
    });

    test('still returns dense hits when lexical filtering fails', async () => {
        vi.mocked(qdrantClient.query).mockResolvedValue({
            points: [
                {
                    id: 'dense',
                    score: 0.9,
                    payload: payload('doc-dense', 'meeting-1', 'Ship Friday'),
                },
            ],
        } as never);
        vi.mocked(qdrantClient.scroll).mockRejectedValue(new Error('full-text unavailable'));

        const results = await searchDocuments('ship', { meetingIds: ['meeting-1'] });

        expect(results).toHaveLength(1);
        expect(results[0]?.matchedBy).toEqual(['vector']);
    });
});
