export type RagSourceType =
    | 'goal'
    | 'key_topic'
    | 'important_moment'
    | 'outcome'
    | 'action_item'
    | 'decision'
    | 'discussion_point'
    | 'risk'
    | 'open_question'
    | 'meeting_detail'
    | 'transcript';

export interface TranscriptSegmentAnchor {
    id: string;
    ordinal: number;
    startMs: number;
    endMs: number;
    text: string;
    speakerLabel?: string | null;
}

export interface RagDocument {
    id: string;
    meetingId: string;
    sourceType: RagSourceType;
    content: string;
    metadata: Record<string, unknown>;
}

export interface TranscriptChunk {
    id: string;
    meetingId: string;
    sourceType: 'transcript';
    content: string;
    metadata: {
        chunkIndex: number;
        startSpeaker?: string;
        endSpeaker?: string;
        segmentId?: string;
        startMs?: number;
        endMs?: number;
        speakerLabel?: string;
    };
}

export interface RetrievedDocument {
    document: RagDocument;
    score: number;
}

export interface RetrieveOptions {
    limit?: number;
    scoreThreshold?: number;
}

export interface SearchOptions {
    /** Already-authorized meeting IDs; the RAG layer does not perform ownership checks. */
    meetingIds: string[];
    limit?: number;
    /** Applied to dense candidates before fusion; lexical candidates still need token overlap. */
    scoreThreshold?: number;
    /** Candidates fetched from each retrieval leg before fusion. */
    candidateLimit?: number;
    /** Maximum results per meeting after fusion. */
    perMeetingLimit?: number;
}

export interface SearchHit {
    document: RagDocument;
    /** Reciprocal-rank fusion score. Use denseScore for similarity comparisons. */
    score: number;
    denseScore?: number;
    lexicalScore?: number;
    matchedBy: Array<'vector' | 'lexical'>;
}

export interface RagConversationTurn {
    role: 'user' | 'assistant';
    content: string;
}

export interface RagCitation {
    documentId: string;
    sourceType: RagSourceType;
    meetingId: string;
    quote: string;
    segmentId?: string;
    startMs?: number;
    endMs?: number;
    speakerLabel?: string;
}

export type RagAnswerState = 'answered' | 'no-answer';

export interface RagAnswerResponse {
    state: RagAnswerState;
    answer: string;
    citations: RagCitation[];
}
