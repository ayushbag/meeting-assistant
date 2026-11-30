import { beforeEach, describe, expect, test, vi } from 'vitest';

const { maintenanceAdd, mediaAdd } = vi.hoisted(() => ({
    maintenanceAdd: vi.fn(),
    mediaAdd: vi.fn(),
}));

vi.mock('../packages/db/src/repositories/index.js', () => ({
    meetingRepository: {
        findMeetingStatus: vi.fn(),
        updateMeetingStatus: vi.fn(),
    },
    recordingRepository: {
        updateRecordingStatus: vi.fn(),
    },
}));

vi.mock('../apps/api/src/config/queue.config.js', () => ({
    getMaintenanceQueue: vi.fn(() => ({ add: maintenanceAdd })),
    getMediaExtractionQueue: vi.fn(() => ({ add: mediaAdd })),
}));

vi.mock('@repo/rag', () => ({
    deleteMeetingDocuments: vi.fn(),
}));

import {
    meetingRepository,
    recordingRepository,
} from '../packages/db/src/repositories/index.js';
import { retryMeetingService } from '../apps/api/src/service/meeting.service.js';

describe('API retry guard for invalid media', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    test('returns 422 without enqueueing a retry for invalid media', async () => {
        vi.mocked(meetingRepository.findMeetingStatus).mockResolvedValue({
            id: 'meeting-1',
            status: 'FAILED',
            error: 'Invalid media: bad bytes',
            recording: {
                status: 'FAILED',
                error: 'Invalid media: bad bytes',
                processingStage: 'upload-validation',
                failureCode: 'INVALID_MEDIA',
                attempt: null,
                maxAttempts: null,
                nextRetryAt: null,
                provider: null,
                requestId: null,
            },
            intelligence: null,
        } as never);

        await expect(retryMeetingService('meeting-1', 'user-1')).rejects.toMatchObject({
            statusCode: 422,
            errorCode: 'MEDIA_REUPLOAD_REQUIRED',
        });

        expect(maintenanceAdd).not.toHaveBeenCalled();
        expect(mediaAdd).not.toHaveBeenCalled();
        expect(recordingRepository.updateRecordingStatus).not.toHaveBeenCalled();
    });

    test('enqueues a retry for recoverable failures', async () => {
        maintenanceAdd.mockResolvedValue({ id: 'retry-job-1' });

        vi.mocked(meetingRepository.findMeetingStatus).mockResolvedValue({
            id: 'meeting-2',
            status: 'FAILED',
            error: 'Provider quota reached',
            recording: {
                status: 'TRANSCRIBING',
                error: 'Provider quota reached',
                processingStage: 'transcription',
                failureCode: 'TRANSCRIPTION_FAILED',
                attempt: 1,
                maxAttempts: 3,
                nextRetryAt: new Date('2026-01-01T00:00:00.000Z'),
                provider: 'gemini',
                requestId: null,
            },
            intelligence: null,
        } as never);

        const result = await retryMeetingService('meeting-2', 'user-1');

        expect(result).toEqual({ meetingId: 'meeting-2', jobId: 'retry-job-1', status: 'queued' });
        expect(maintenanceAdd).toHaveBeenCalledTimes(1);
    });
});
