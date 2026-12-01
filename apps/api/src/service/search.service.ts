import { meetingRepository } from '@repo/db/repositories';
import { searchDocuments, type RagSourceType } from '@repo/rag';

import { BadRequestException } from '../utils/app-error.js';
import { auditDeniedMeetingAccess } from '../utils/audit.js';

export interface SearchResultItem {
    documentId: string;
    meetingId: string;
    sourceType: RagSourceType;
    content: string;
    metadata: Record<string, unknown>;
    /** Reciprocal-rank fusion score, not a similarity score. */
    rankScore: number;
    denseScore?: number;
    lexicalScore?: number;
    matchedBy: Array<'vector' | 'lexical'>;
}

export interface SearchMeetingsResult {
    query: string;
    count: number;
    results: SearchResultItem[];
}

export const searchMeetingsService = async (
    userId: string,
    query: string,
    requestedMeetingIds: string[] = [],
): Promise<SearchMeetingsResult> => {
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
        throw new BadRequestException('Search query cannot be empty');
    }

    const ownedMeetings = await meetingRepository.findOwnedMeetingIdsForSearch(userId);
    const ownedIds = new Set(ownedMeetings.map((meeting) => meeting.id));

    const requested = [...new Set(requestedMeetingIds.map((id) => id.trim()).filter(Boolean))];
    const denied = requested.filter((id) => !ownedIds.has(id));

    if (denied.length > 0) {
        await Promise.all(
            denied.map((meetingId) =>
                auditDeniedMeetingAccess({
                    meetingId,
                    userId,
                    action: 'search',
                }),
            ),
        );
    }

    const meetingIds =
        requested.length > 0
            ? requested.filter((id) => ownedIds.has(id))
            : [...ownedIds];

    if (meetingIds.length === 0) {
        return { query: trimmedQuery, count: 0, results: [] };
    }

    const hits = await searchDocuments(trimmedQuery, { meetingIds });

    return {
        query: trimmedQuery,
        count: hits.length,
        results: hits.map((hit) => ({
            documentId: hit.document.id,
            meetingId: hit.document.meetingId,
            sourceType: hit.document.sourceType,
            content: hit.document.content,
            metadata: hit.document.metadata,
            rankScore: hit.score,
            ...(hit.denseScore !== undefined ? { denseScore: hit.denseScore } : {}),
            ...(hit.lexicalScore !== undefined ? { lexicalScore: hit.lexicalScore } : {}),
            matchedBy: hit.matchedBy,
        })),
    };
};
