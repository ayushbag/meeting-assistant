import { MeetingStatus, RecordingStatus } from '@repo/db';
import { meetingRepository } from '@repo/db/repositories';
import { logger } from '@repo/logger';

import { updateRecordingStatus, type RecordingStatusDiagnostics } from './recording.service.js';

const errorMessage = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

const retryDiagnostics: RecordingStatusDiagnostics = {
    processingStage: null,
    failureCode: null,
    attempt: null,
    maxAttempts: null,
    nextRetryAt: null,
    provider: null,
    requestId: null,
};

const setMeetingStatus = async (
    meetingId: string,
    status: MeetingStatus,
    error: string | null = null,
) => {
    await meetingRepository.updateMeetingStatus(meetingId, status, error);
};

/** Media extraction started: both models leave the upload state. */
export const startMediaExtraction = async (recordingId: string, meetingId: string) => {
    await setMeetingStatus(meetingId, MeetingStatus.PROCESSING);
    await updateRecordingStatus(recordingId, RecordingStatus.EXTRACTING_AUDIO, null, {
        ...retryDiagnostics,
        processingStage: 'audio-extraction',
    });
};

/** Audio is persisted and the AI job is enqueued; transcription is next. */
export const finishMediaExtraction = async (recordingId: string, meetingId: string) => {
    await setMeetingStatus(meetingId, MeetingStatus.PROCESSING);
    await updateRecordingStatus(recordingId, RecordingStatus.TRANSCRIBING, null, {
        ...retryDiagnostics,
        processingStage: 'transcription',
    });
};

/** AI processing started, either from transcription or a later stage. */
export const startAIProcessing = async (recordingId: string, meetingId: string) => {
    await setMeetingStatus(meetingId, MeetingStatus.PROCESSING);
    await updateRecordingStatus(recordingId, RecordingStatus.TRANSCRIBING, null, {
        ...retryDiagnostics,
        processingStage: 'transcription',
    });
};

/** Transcript persisted; summary and intelligence generation can now run. */
export const markSummarizing = async (recordingId: string, meetingId: string) => {
    await setMeetingStatus(meetingId, MeetingStatus.PROCESSING);
    await updateRecordingStatus(recordingId, RecordingStatus.SUMMARIZING, null, {
        ...retryDiagnostics,
        processingStage: 'summary',
    });
};

/** Intelligence and local artifacts are complete; indexing is tracked separately. */
export const markCompleted = async (recordingId: string, meetingId: string) => {
    await setMeetingStatus(meetingId, MeetingStatus.COMPLETED);
    await updateRecordingStatus(recordingId, RecordingStatus.COMPLETED, null, retryDiagnostics);
};

export interface RetryWaitingOptions {
    stage: string;
    failureCode: string;
    attempt: number;
    maxAttempts: number;
    nextRetryAt: Date;
    provider?: string;
    requestId?: string;
}

/** An automatic retry is pending: keep the meeting in PROCESSING, not FAILED. */
export const markRetryWaiting = async (
    recordingId: string,
    meetingId: string,
    error: unknown,
    options: RetryWaitingOptions,
) => {
    const message = errorMessage(error);
    try {
        await setMeetingStatus(meetingId, MeetingStatus.PROCESSING, message);
        await updateRecordingStatus(recordingId, RecordingStatus.TRANSCRIBING, message, {
            processingStage: options.stage,
            failureCode: options.failureCode,
            attempt: options.attempt,
            maxAttempts: options.maxAttempts,
            nextRetryAt: options.nextRetryAt,
            provider: options.provider ?? null,
            requestId: options.requestId ?? null,
        });
    } catch (statusError) {
        logger.error(
            { err: statusError, recordingId, meetingId },
            'Failed to persist retry-waiting status',
        );
    }
};

/** No automatic retry remains for the current attempt. */
export const markFailed = async (
    recordingId: string,
    meetingId: string,
    error: unknown,
    diagnostics: RecordingStatusDiagnostics = {},
) => {
    const message = errorMessage(error);

    try {
        await setMeetingStatus(meetingId, MeetingStatus.FAILED, message);
        await updateRecordingStatus(recordingId, RecordingStatus.FAILED, message, {
            ...retryDiagnostics,
            ...diagnostics,
            nextRetryAt: null,
        });
    } catch (statusError) {
        // The original pipeline error is the one worth surfacing to BullMQ.
        logger.error(
            { err: statusError, recordingId, meetingId },
            'Failed to persist failure status',
        );
    }
};
