import { qdrantConfig, retrievalConfig } from './config.js';
import { embedText } from './embeddings.js';
import { qdrantClient } from './qdrant.js';
import type {
    RagDocument,
    RagSourceType,
    RetrieveOptions,
    RetrievedDocument,
    SearchHit,
    SearchOptions,
} from './types.js';

const RRF_K = 60;
const MEETING_ID_BATCH_SIZE = 100;

const RESERVED_PAYLOAD_KEYS = new Set([
    'documentId',
    'meetingId',
    'sourceType',
    'content',
    'metadata',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readMetadata(payload: Record<string, unknown>): Record<string, unknown> {
    if (isRecord(payload.metadata)) {
        return payload.metadata;
    }

    return Object.fromEntries(
        Object.entries(payload).filter(
            ([key]) => !RESERVED_PAYLOAD_KEYS.has(key),
        ),
    );
}

function toDocument(payload: Record<string, unknown>): RagDocument | null {
    const id = payload.documentId;
    const meetingId = payload.meetingId;
    const sourceType = payload.sourceType;
    const content = payload.content;

    if (
        typeof id !== 'string' ||
        typeof meetingId !== 'string' ||
        typeof sourceType !== 'string' ||
        typeof content !== 'string'
    ) {
        return null;
    }

    return {
        id,
        meetingId,
        sourceType: sourceType as RagSourceType,
        content,
        metadata: readMetadata(payload),
    };
}

function tokenize(text: string): string[] {
    return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function lexicalScore(query: string, content: string): number {
    const queryTokens = [...new Set(tokenize(query))].filter((token) => token.length > 1);
    if (queryTokens.length === 0) return 0;

    const contentTokens = new Set(tokenize(content));
    const overlap = queryTokens.filter((token) => contentTokens.has(token)).length;
    const coverage = overlap / queryTokens.length;
    const phraseBonus = content.toLowerCase().includes(query.toLowerCase().trim()) ? 0.2 : 0;

    return Math.min(1, coverage * 0.8 + phraseBonus);
}

export async function retrieveDocuments(
    meetingId: string,
    query: string,
    options: RetrieveOptions = {},
): Promise<RetrievedDocument[]> {
    const limit = options.limit ?? retrievalConfig.topK;
    const scoreThreshold =
        options.scoreThreshold ?? retrievalConfig.scoreThreshold;

    const embedding = await embedText(query);

    const results = await qdrantClient.query(qdrantConfig.collection, {
        query: embedding,
        limit,
        with_payload: true,
        filter: {
            must: [
                {
                    key: 'meetingId',
                    match: {
                        value: meetingId,
                    },
                },
            ],
        },
    });

    return results.points.flatMap((result) => {
        const score = result.score ?? 0;

        if (score < scoreThreshold || !isRecord(result.payload)) {
            return [];
        }

        const document = toDocument(result.payload);

        if (!document) {
            return [];
        }

        return [{ document, score }];
    });
}

export async function searchDocuments(
    query: string,
    options: SearchOptions,
): Promise<SearchHit[]> {
    const trimmedQuery = query.trim();
    const meetingIds = [...new Set(options.meetingIds.filter(Boolean))];
    const meetingIdSet = new Set(meetingIds);

    if (!trimmedQuery || meetingIds.length === 0) {
        return [];
    }

    const limit = options.limit ?? retrievalConfig.topK;
    const scoreThreshold =
        options.scoreThreshold ?? retrievalConfig.scoreThreshold;
    const candidateLimit = options.candidateLimit ?? Math.max(limit * 4, 20);
    const perMeetingLimit = options.perMeetingLimit ?? 2;

    const embedding = await embedText(trimmedQuery);

    const batches: string[][] = [];
    for (let index = 0; index < meetingIds.length; index += MEETING_ID_BATCH_SIZE) {
        batches.push(meetingIds.slice(index, index + MEETING_ID_BATCH_SIZE));
    }

    const candidates = await Promise.all(
        batches.map(async (batchMeetingIds) => {
            const meetingFilter = {
                must: [{ key: 'meetingId', match: { any: batchMeetingIds } }],
            };

            const denseResults = await qdrantClient.query(qdrantConfig.collection, {
                query: embedding,
                score_threshold: scoreThreshold,
                limit: candidateLimit,
                with_payload: true,
                filter: meetingFilter,
            });

            // Lexical search is an enhancement. If full-text filtering is
            // unavailable, dense results still answer the query.
            let lexicalPoints: Array<{ payload?: unknown }> = [];
            try {
                const lexicalResults = await qdrantClient.scroll(qdrantConfig.collection, {
                    filter: {
                        must: [
                            ...meetingFilter.must,
                            { key: 'content', match: { text_any: trimmedQuery } },
                        ],
                    },
                    limit: candidateLimit,
                    with_payload: true,
                });
                lexicalPoints = lexicalResults.points;
            } catch {
                lexicalPoints = [];
            }

            return {
                dense: denseResults.points.flatMap((result): RetrievedDocument[] => {
                    const score = result.score ?? 0;

                    if (score < scoreThreshold || !isRecord(result.payload)) {
                        return [];
                    }

                    const document = toDocument(result.payload);
                    return document && meetingIdSet.has(document.meetingId)
                        ? [{ document, score }]
                        : [];
                }),
                lexical: lexicalPoints.flatMap((point): RetrievedDocument[] => {
                    if (!isRecord(point.payload)) return [];

                    const document = toDocument(point.payload);
                    if (!document || !meetingIdSet.has(document.meetingId)) return [];

                    const score = lexicalScore(trimmedQuery, document.content);
                    return score > 0 ? [{ document, score }] : [];
                }),
            };
        }),
    );

    const denseHits = candidates.flatMap((candidate) => candidate.dense);
    const lexicalHits = candidates.flatMap((candidate) => candidate.lexical);

    const fused = new Map<string, SearchHit>();
    const addHit = (
        hit: RetrievedDocument,
        source: 'vector' | 'lexical',
        rank: number,
        rawScore: number,
    ) => {
        const contribution = 1 / (RRF_K + rank);
        const existing = fused.get(hit.document.id);

        if (!existing) {
            fused.set(hit.document.id, {
                document: hit.document,
                score: contribution,
                ...(source === 'vector' ? { denseScore: rawScore } : { lexicalScore: rawScore }),
                matchedBy: [source],
            });
            return;
        }

        existing.score += contribution;
        if (!existing.matchedBy.includes(source)) existing.matchedBy.push(source);
        if (source === 'vector') existing.denseScore = rawScore;
        else existing.lexicalScore = rawScore;
    };

    denseHits.forEach((hit, index) => addHit(hit, 'vector', index + 1, hit.score));
    lexicalHits.forEach((hit, index) => addHit(hit, 'lexical', index + 1, hit.score));

    const sorted = [...fused.values()].sort(
        (a, b) =>
            b.score - a.score ||
            (b.denseScore ?? 0) - (a.denseScore ?? 0) ||
            (b.lexicalScore ?? 0) - (a.lexicalScore ?? 0) ||
            a.document.id.localeCompare(b.document.id),
    );

    const counts = new Map<string, number>();
    const results: SearchHit[] = [];

    for (const hit of sorted) {
        const used = counts.get(hit.document.meetingId) ?? 0;
        if (used >= perMeetingLimit) continue;

        counts.set(hit.document.meetingId, used + 1);
        results.push(hit);
        if (results.length >= limit) break;
    }

    return results;
}
