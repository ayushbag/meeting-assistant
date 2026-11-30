import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
    validateMediaFile,
    getRecordingById,
    startMediaExtraction,
    markFailed,
    markRetryWaiting,
    incrementMetric,
    tagRecording,
    downloadToTemp,
    cleanupTempFiles,
    classifyAiError,
} = vi.hoisted(() => ({
    validateMediaFile: vi.fn(),
    getRecordingById: vi.fn(),
    startMediaExtraction: vi.fn(),
    markFailed: vi.fn(),
    markRetryWaiting: vi.fn(),
    incrementMetric: vi.fn(),
    tagRecording: vi.fn(),
    downloadToTemp: vi.fn(),
    cleanupTempFiles: vi.fn(),
    classifyAiError: vi.fn(),
}));

vi.mock('@repo/media', async () => {
    const actual = await vi.importActual<typeof import('../packages/media/src/index.js')>(
        '../packages/media/src/index.js',
    );
    return { ...actual, validateMediaFile };
});

// Workspace packages resolve to their source entry, so mock that resolved path
// as well. Otherwise the real ffprobe-dependent validator runs on hosts that
// do not have ffmpeg/ffprobe installed.
vi.mock('../packages/media/src/index.js', async () => {
    const actual = await vi.importActual<typeof import('../packages/media/src/index.js')>(
        '../packages/media/src/index.js',
    );
    return { ...actual, validateMediaFile };
});

vi.mock('../packages/storage/src/index.js', () => ({
    deleteRecording: vi.fn(),
    tagRecording,
}));

vi.mock('../apps/worker/src/config/storage.config.js', () => ({
    getStorageClient: vi.fn(),
}));

vi.mock('../apps/worker/src/config/queue.config.js', () => ({
    getAIProcessingQueue: vi.fn(),
}));

vi.mock('../apps/worker/src/services/recording.service.js', () => ({
    getRecordingById,
    updateRecording: vi.fn(),
}));

vi.mock('../apps/worker/src/services/meeting-status.service.js', () => ({
    startMediaExtraction,
    markFailed,
    markRetryWaiting,
    finishMediaExtraction: vi.fn(),
}));

vi.mock('../apps/worker/src/services/audio-guardrails.js', () => ({
    assertMeetingDurationWithinLimit: vi.fn(),
}));

vi.mock('../apps/worker/src/services/ai-error.service.js', () => ({
    classifyAiError,
    getAiBackoffDelay: vi.fn(),
}));

vi.mock('../apps/worker/src/services/metrics.service.js', () => ({
    incrementMetric,
}));

vi.mock('../apps/worker/src/services/storage.service.js', () => ({
    downloadToTemp,
}));

vi.mock('../apps/worker/src/services/media.service.js', () => ({
    cleanupTempFiles,
}));

import { InvalidMediaError } from '../packages/media/src/index.js';
import { processMediaExtractionJob } from '../apps/worker/src/processors/media.processor.js';

const job = {
    data: {
        recordingId: 'recording-1',
        correlationId: 'correlation-1',
        requestId: 'request-1',
    },
    opts: { attempts: 3 },
    attemptsMade: 0,
} as never;

describe('worker invalid media handling', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        validateMediaFile.mockRejectedValue(
            new InvalidMediaError('The file is not a valid audio recording.', 'UNREADABLE_MEDIA'),
        );
        getRecordingById.mockResolvedValue({
            id: 'recording-1',
            meetingId: 'meeting-1',
            fileName: 'source.mp3',
            fileKey: 'recordings/source.mp3',
        });
        downloadToTemp.mockResolvedValue('C:\\temp\\source.mp3');
        startMediaExtraction.mockResolvedValue(undefined);
        markFailed.mockResolvedValue(undefined);
        tagRecording.mockResolvedValue({ fileKey: 'recordings/source.mp3', tagged: true });
        cleanupTempFiles.mockResolvedValue(undefined);
        classifyAiError.mockReturnValue('transient');
    });

    test('persists a terminal failure, emits a metric, and resolves without retrying', async () => {
        await expect(processMediaExtractionJob(job)).resolves.toBeUndefined();

        expect(validateMediaFile).toHaveBeenCalledWith(
            'C:\\temp\\source.mp3',
            expect.objectContaining({
                timeoutMs: expect.any(Number),
                decodeSeconds: expect.any(Number),
            }),
        );

        expect(markFailed).toHaveBeenCalledWith(
            'recording-1',
            'meeting-1',
            expect.objectContaining({ code: 'INVALID_MEDIA' }),
            expect.objectContaining({
                processingStage: 'media-validation',
                failureCode: 'INVALID_MEDIA',
            }),
        );
        expect(tagRecording).toHaveBeenCalledWith(
            expect.objectContaining({ fileKey: 'recordings/source.mp3' }),
        );
        expect(incrementMetric).toHaveBeenCalledWith(
            'media.invalid',
            expect.objectContaining({ stage: 'audio-extraction', source: 'worker' }),
        );
        expect(markRetryWaiting).not.toHaveBeenCalled();
        expect(classifyAiError).not.toHaveBeenCalled();
        expect(cleanupTempFiles).toHaveBeenCalledWith('C:\\temp\\source.mp3', '');
    });
});
