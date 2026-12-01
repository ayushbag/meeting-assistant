import { beforeEach, describe, expect, test, vi } from 'vitest';

const { findOwnedMeetingIdsForSearch, searchDocuments, auditDeniedMeetingAccess } =
    vi.hoisted(() => ({
        findOwnedMeetingIdsForSearch: vi.fn(),
        searchDocuments: vi.fn(),
        auditDeniedMeetingAccess: vi.fn(async () => undefined),
    }));

vi.mock('../packages/db/src/repositories/index.js', () => ({
    meetingRepository: { findOwnedMeetingIdsForSearch },
}));

vi.mock('../packages/rag/src/index.js', () => ({ searchDocuments }));

vi.mock('../apps/api/src/utils/audit.js', () => ({ auditDeniedMeetingAccess }));

import { meetingRepository } from '../packages/db/src/repositories/index.js';
import { searchDocuments as ragSearchDocuments } from '../packages/rag/src/index.js';

import { searchMeetingsService } from '../apps/api/src/service/search.service.js';

const hit = {
    document: {
        id: 'doc-1',
        meetingId: 'meeting-1',
        sourceType: 'important_moment' as const,
        content: 'We ship Friday.',
        metadata: { segmentId: 'segment-1' },
    },
    score: 0.03,
    denseScore: 0.91,
    matchedBy: ['vector' as const],
};

describe('searchMeetingsService', () => {
    beforeEach(() => {
        findOwnedMeetingIdsForSearch.mockReset();
        ragSearchDocuments.mockReset();
        auditDeniedMeetingAccess.mockReset();
    });

    test('searches all completed owned meetings when no scope is requested', async () => {
        findOwnedMeetingIdsForSearch.mockResolvedValue([
            { id: 'meeting-1' },
            { id: 'meeting-2' },
        ]);
        ragSearchDocuments.mockResolvedValue([hit]);

        const result = await searchMeetingsService('user-1', 'ship date');
        expect(ragSearchDocuments).toHaveBeenCalledWith('ship date', {
            meetingIds: ['meeting-1', 'meeting-2'],
        });
        expect(result).toEqual({
            query: 'ship date',
            count: 1,
            results: [
                {
                    documentId: 'doc-1',
                    meetingId: 'meeting-1',
                    sourceType: 'important_moment',
                    content: 'We ship Friday.',
                    metadata: { segmentId: 'segment-1' },
                    rankScore: 0.03,
                    denseScore: 0.91,
                    matchedBy: ['vector'],
                },
            ],
        });
    });

    test('intersects requested IDs with owned IDs and audits denied ones', async () => {
        findOwnedMeetingIdsForSearch.mockResolvedValue([
            { id: 'meeting-1' },
            { id: 'meeting-2' },
        ]);
        ragSearchDocuments.mockResolvedValue([]);

        await searchMeetingsService('user-1', 'budget', ['meeting-1', 'foreign']);

        expect(ragSearchDocuments).toHaveBeenCalledWith('budget', {
            meetingIds: ['meeting-1'],
        });
        expect(meetingRepository.findOwnedMeetingIdsForSearch).toHaveBeenCalledWith('user-1');
        expect(auditDeniedMeetingAccess).toHaveBeenCalledWith({
            meetingId: 'foreign',
            userId: 'user-1',
            action: 'search',
        });
    });

    test('does not search when every requested ID is foreign', async () => {
        findOwnedMeetingIdsForSearch.mockResolvedValue([{ id: 'meeting-1' }]);

        const result = await searchMeetingsService('user-1', 'budget', ['foreign']);

        expect(result).toEqual({ query: 'budget', count: 0, results: [] });
        expect(ragSearchDocuments).not.toHaveBeenCalled();
    });

    test('rejects an empty query before any lookup', async () => {
        await expect(searchMeetingsService('user-1', '   ')).rejects.toThrow(
            'Search query cannot be empty',
        );
        expect(findOwnedMeetingIdsForSearch).not.toHaveBeenCalled();
        expect(searchDocuments).not.toHaveBeenCalled();
    });
});
