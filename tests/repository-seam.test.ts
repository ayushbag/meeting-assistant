import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../packages/db/src/repositories/index.js', () => ({
    meetingRepository: {
        findOwnedMeetingId: vi.fn(),
        findMeetingOwner: vi.fn(),
    },
    meetingIntelligenceRepository: {
        findIntelligenceResult: vi.fn(),
    },
    summaryRepository: {
        findSummaryResult: vi.fn(),
    },
    transcriptRepository: {
        findTranscriptContent: vi.fn(),
    },
}));

import {
    meetingRepository,
    summaryRepository,
    transcriptRepository,
} from '../packages/db/src/repositories/index.js';
import { getSummaryResultService } from '../apps/api/src/service/results.service.js';

const usableTranscript = `Speaker 1: ${'x'.repeat(120)}`;

describe('API service repository seam', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(meetingRepository.findOwnedMeetingId).mockResolvedValue({
            id: 'meeting-1',
        } as never);
        vi.mocked(transcriptRepository.findTranscriptContent).mockResolvedValue({
            content: usableTranscript,
        } as never);
        vi.mocked(summaryRepository.findSummaryResult).mockResolvedValue({
            meetingId: 'meeting-1',
            markdown: '# Summary',
            promptVersion: 'prompt-v1',
            model: 'model-v1',
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        } as never);
    });

    test('loads a summary through repositories without direct Prisma access', async () => {
        const result = await getSummaryResultService('meeting-1', 'user-1');

        expect(result.markdown).toBe('# Summary');
        expect(meetingRepository.findOwnedMeetingId).toHaveBeenCalledWith('meeting-1', 'user-1');
        expect(transcriptRepository.findTranscriptContent).toHaveBeenCalledWith('meeting-1');
        expect(summaryRepository.findSummaryResult).toHaveBeenCalledWith('meeting-1');
    });

    test('records a denied cross-user lookup through the same seam', async () => {
        vi.mocked(meetingRepository.findOwnedMeetingId).mockResolvedValue(null);
        vi.mocked(meetingRepository.findMeetingOwner).mockResolvedValue({
            createdById: 'other-user',
        } as never);

        await expect(getSummaryResultService('meeting-1', 'user-1')).rejects.toThrow(
            'Meeting not found',
        );
        expect(meetingRepository.findMeetingOwner).toHaveBeenCalledWith('meeting-1');
        expect(summaryRepository.findSummaryResult).not.toHaveBeenCalled();
    });
});
