import { RecordingStatus } from '@repo/db';
import { recordingRepository, type RecordingStatusDiagnostics } from '@repo/db/repositories';
import { MediaFileMetadata } from '../types.js';
import { logger } from '@repo/logger';

export type { RecordingStatusDiagnostics };

export const getRecordingById = async (recordingId: string) => {
    const recording = await recordingRepository.findRecordingById(recordingId);

    if (!recording) {
        throw new Error(`Recording ${recordingId} not found`);
    }

    // logging
    logger.info(`Got Recording: ${recording.id}`);

    return recording;
};

export const updateRecordingStatus = async (
    recordingId: string,
    status: RecordingStatus,
    error: string | null = null,
    diagnostics: RecordingStatusDiagnostics = {},
) => {
    await recordingRepository.updateRecordingStatus(recordingId, status, error, diagnostics);

    logger.info(`Recording status updated in DB: ${recordingId} -> ${status}`);
};

export const updateRecording = async (recordingId: string, metadata: MediaFileMetadata) => {
    await recordingRepository.updateRecordingMetadata(recordingId, {
        duration: metadata.duration,
        size: BigInt(metadata.size),
    });

    // logging
    logger.info(`Recording updated in DB: ${recordingId}`);
};
