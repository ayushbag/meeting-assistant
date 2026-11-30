import { prisma } from '../client.js';
import type { RecordingStatus } from '../index.js';

export interface RecordingStatusDiagnostics {
    processingStage?: string | null;
    failureCode?: string | null;
    attempt?: number | null;
    maxAttempts?: number | null;
    nextRetryAt?: Date | null;
    provider?: string | null;
    requestId?: string | null;
}

export const findUploadRecordingByKey = (fileKey: string, userId: string) =>
    prisma.recording.findFirst({
        where: {
            fileKey,
            meeting: { createdById: userId },
        },
        select: {
            id: true,
            meetingId: true,
            fileKey: true,
            status: true,
        },
    });

export const upsertUploadRecording = (data: {
    meetingId: string;
    fileName: string;
    fileKey: string;
    fileUrl: string;
    mimeType: string;
    size: number;
    status: RecordingStatus;
}) =>
    prisma.recording.upsert({
        where: { meetingId: data.meetingId },
        create: {
            meetingId: data.meetingId,
            fileName: data.fileName,
            fileKey: data.fileKey,
            fileUrl: data.fileUrl,
            mimeType: data.mimeType,
            size: data.size,
            status: data.status,
        },
        update: {
            fileName: data.fileName,
            fileKey: data.fileKey,
            fileUrl: data.fileUrl,
            mimeType: data.mimeType,
            size: data.size,
            status: data.status,
        },
    });

export const abortUploadingRecording = (id: string) =>
    prisma.recording.updateMany({
        where: {
            id,
            status: 'UPLOADING',
        },
        data: {
            status: 'FAILED',
            error: 'Upload aborted by meeting owner',
        },
    });

export const completeUploadRecording = (id: string, data: { mimeType: string; size: number }) =>
    prisma.recording.update({
        where: { id },
        data: {
            mimeType: data.mimeType,
            size: data.size,
            status: 'UPLOADED',
        },
    });

export const findRecordingById = (recordingId: string) =>
    prisma.recording.findUnique({
        where: { id: recordingId },
    });

export const updateRecordingStatus = (
    recordingId: string,
    status: RecordingStatus,
    error: string | null,
    diagnostics: RecordingStatusDiagnostics,
) =>
    prisma.recording.update({
        where: { id: recordingId },
        data: {
            status,
            error,
            ...diagnostics,
        },
    });

export const updateRecordingMetadata = (
    recordingId: string,
    data: { duration: number | null; size: bigint },
) =>
    prisma.recording.update({
        where: { id: recordingId },
        data: {
            duration: data.duration,
            size: data.size,
        },
    });

export const updateRecordingAudio = (
    recordingId: string,
    data: {
        audioFileName: string;
        audioFileKey: string;
        audioMimeType: string;
        audioSize: bigint;
    },
) =>
    prisma.recording.update({
        where: { id: recordingId },
        data: {
            audioFileName: data.audioFileName,
            audioFileKey: data.audioFileKey,
            audioMimeType: data.audioMimeType,
            audioSize: data.audioSize,
        },
    });
