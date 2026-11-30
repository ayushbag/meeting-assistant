import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import {
    abortMultipartUploadSchema,
    completeMultipartUploadSchema,
    createMeetingSchema,
    initiateMultipartUploadSchema,
    listMeetingsQuerySchema,
    listMultipartUploadPartsSchema,
    multipartUploadPartSchema,
    updateMeetingSchema,
    updateMeetingTypeSchema,
} from '../validation/meeting.validation.js';
import { MeetingStatus, MeetingType, Prisma, RecordingStatus } from '@repo/db';
import { meetingRepository, recordingRepository } from '@repo/db/repositories';
import { logger } from '@repo/logger';
import { InvalidMediaError, validateMediaFile } from '@repo/media';
import { deleteMeetingDocuments } from '@repo/rag';
import { auditDeniedMeetingAccess } from '../utils/audit.js';
import {
    BadRequestException,
    InternalServerError,
    NotFoundException,
    UnprocessableEntityException,
} from '../utils/app-error.js';
import { ErrorCodeEnum } from '../enums/error-code.enum.js';
import {
    abortMultipartUpload,
    completeMultipartUpload,
    createMultipartUpload,
    deleteObjectsForMeeting,
    getMultipartUploadPartUrl,
    headRecording,
    listMultipartUploadParts,
    isValidFileExtension,
    isValidMimeType,
    tagRecording,
} from '@repo/storage';
import { downloadRecordingToTemp } from '../utils/temp-media.js';
import { getStorageClient } from '../config/storage.config.js';
import { env } from '../config/app.config.js';
import { getMaintenanceQueue, getMediaExtractionQueue } from '../config/queue.config.js';
import { JOB_NAMES } from '@repo/queue';

/**
 * Resolves an upload file key only when it belongs to the caller and to the
 * meeting in the URL. Prevents signing or completing another user's upload.
 */
const findOwnedRecordingForUpload = async (fileKey: string, meetingId: string, userId: string) => {
    const recording = await recordingRepository.findUploadRecordingByKey(fileKey, userId);

    if (!recording || recording.meetingId !== meetingId) {
        await auditDeniedMeetingAccess({
            meetingId,
            userId,
            action: 'meeting.upload_access',
        });
        throw new NotFoundException('Recording not found');
    }

    return recording;
};

/** Terminal invalid media: record diagnostics, tag the object, and never enqueue. */
const markInvalidMediaUpload = async ({
    recordingId,
    meetingId,
    fileKey,
    error,
    correlationId,
}: {
    recordingId: string;
    meetingId: string;
    fileKey: string;
    error: InvalidMediaError;
    correlationId?: string;
}) => {
    const message = `Invalid media: ${error.message}`;

    await recordingRepository.updateRecordingStatus(
        recordingId,
        RecordingStatus.FAILED,
        message,
        {
            processingStage: 'upload-validation',
            failureCode: error.code,
            attempt: null,
            maxAttempts: null,
            nextRetryAt: null,
            provider: null,
            requestId: correlationId ?? null,
        },
    );
    await meetingRepository.updateMeetingStatus(meetingId, MeetingStatus.FAILED, message);

    try {
        await tagRecording({
            client: getStorageClient(),
            bucket: env.S3_BUCKET_NAME,
            fileKey,
            tags: {
                'meetinglens-status': 'invalid',
                'meetinglens-recording-id': recordingId,
            },
        });
    } catch (tagError) {
        logger.warn(
            { err: tagError, recordingId, fileKey, requestId: correlationId },
            'Failed to tag invalid media object',
        );
    }

    logger.error(
        {
            event: 'media.invalid',
            audit: true,
            meetingId,
            recordingId,
            fileKey,
            reason: error.reason,
            requestId: correlationId,
            correlationId,
        },
        'Invalid media rejected before processing',
    );
};

export const createMeetingService = async (
    body: z.infer<typeof createMeetingSchema>,
    userId: string,
) => {
    const meeting = await meetingRepository.createMeeting({
        title: body.title,
        description: body.description,
        createdById: userId,
    });

    if (!meeting) {
        throw new InternalServerError('Failed to create meeting');
    }

    return meeting;
};

export const getMeetingsService = async (
    query: z.infer<typeof listMeetingsQuerySchema>,
    userId: string,
) => {
    const where: Prisma.MeetingWhereInput = {
        createdById: userId,
        ...(query.status !== undefined && { status: query.status }),
        ...(query.type !== undefined && { type: query.type }),
    };

    const primaryOrder: Prisma.MeetingOrderByWithRelationInput = (() => {
        switch (query.sort) {
            case 'title':
                return { title: query.order };
            case 'status':
                return { status: query.order };
            case 'type':
                return { type: query.order };
            case 'updatedAt':
                return { updatedAt: query.order };
            case 'createdAt':
            default:
                return { createdAt: query.order };
        }
    })();

    const [items, total] = await meetingRepository.listMeetingsPaged({
        where,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: [primaryOrder, { id: 'asc' }],
    });

    return {
        items,
        total,
        page: query.page,
        limit: query.limit,
    };
};

export const getMeetingService = async (meetingId: string, userId: string) => {
    const meeting = await meetingRepository.findOwnedMeeting(meetingId, userId);

    if (!meeting) {
        await auditDeniedMeetingAccess({ meetingId, userId, action: 'meeting.read' });
        throw new NotFoundException('Meeting not found');
    }

    return meeting;
};

export const updateMeetingService = async (
    body: z.infer<typeof updateMeetingSchema>,
    meetingId: string,
    userId: string,
) => {
    const existingMeeting = await meetingRepository.findOwnedMeetingId(meetingId, userId);

    if (!existingMeeting) {
        await auditDeniedMeetingAccess({ meetingId, userId, action: 'meeting.update' });
        throw new NotFoundException('Meeting not found');
    }

    const meeting = await meetingRepository.updateMeetingDetails(meetingId, {
        title: body.title,
        description: body.description,
    });

    return meeting;
};

export const deleteMeetingService = async (meetingId: string, userId: string) => {
    const existingMeeting = await meetingRepository.findOwnedMeetingId(meetingId, userId);

    if (!existingMeeting) {
        await auditDeniedMeetingAccess({ meetingId, userId, action: 'meeting.delete' });
        throw new NotFoundException('Meeting not found');
    }

    const cleanup = {
        storage: { ok: false, deleted: 0 },
        qdrant: { ok: false },
    };

    // Cleanup is best-effort: a storage or vector-store outage must not strand
    // the meeting row, so failures are logged and reported in the response.
    try {
        const result = await deleteObjectsForMeeting({
            client: getStorageClient(),
            bucket: env.S3_BUCKET_NAME ?? 'meetings',
            meetingId,
        });

        cleanup.storage = { ok: true, deleted: result.deleted };
    } catch (error) {
        logger.error({ err: error, meetingId }, 'Failed to delete meeting storage objects');
    }

    try {
        await deleteMeetingDocuments(meetingId);
        cleanup.qdrant = { ok: true };
    } catch (error) {
        logger.error({ err: error, meetingId }, 'Failed to delete meeting vectors');
    }

    try {
        const meeting = await meetingRepository.deleteMeeting(existingMeeting.id);

        return {
            ...meeting,
            cleanup,
        };
    } catch (error) {
        // Prisma P2025: Record not found (e.g. deleted between check and delete)
        if (
            error &&
            typeof error === 'object' &&
            'code' in error &&
            (error as { code: string }).code === 'P2025'
        ) {
            throw new NotFoundException('Meeting not found');
        }
        throw error;
    }
};

export const initiateMultipartUploadService = async (
    body: z.infer<typeof initiateMultipartUploadSchema>,
    meetingId: string,
    userId: string,
) => {
    const meeting = await meetingRepository.findOwnedMeeting(meetingId, userId);

    if (!meeting) {
        await auditDeniedMeetingAccess({ meetingId, userId, action: 'meeting.upload_initiate' });
        throw new NotFoundException('Meeting not found');
    }

    if (!isValidMimeType(body.mimeType) || !isValidFileExtension(body.fileName)) {
        throw new BadRequestException(
            'Unsupported file type. Only audio/video recordings are allowed.',
        );
    }

    const upload = await createMultipartUpload({
        client: getStorageClient(),
        bucket: env.S3_BUCKET_NAME ?? 'meetings',
        meetingId: meeting.id,
        fileName: body.fileName,
        mimeType: body.mimeType,
    });

    // A meeting can have at most one recording (Recording.meetingId is @unique),
    // so re-initiating an upload for a meeting that already has a recording row
    // must replace it rather than crash with a unique-constraint error.
    await recordingRepository.upsertUploadRecording({
        meetingId: meeting.id,
        fileName: body.fileName,
        fileKey: upload.fileKey,
        fileUrl: `s3://${env.S3_BUCKET_NAME ?? 'meetings'}/${upload.fileKey}`,
        mimeType: body.mimeType,
        size: 0,
        status: RecordingStatus.UPLOADING,
    });

    return {
        uploadId: upload.uploadId,
        fileKey: upload.fileKey,
    };
};

export const getMultipartUploadPartUrlService = async (
    body: z.infer<typeof multipartUploadPartSchema>,
    meetingId: string,
    userId: string,
) => {
    const recording = await findOwnedRecordingForUpload(body.fileKey, meetingId, userId);

    const url = await getMultipartUploadPartUrl({
        client: getStorageClient(),
        bucket: env.S3_BUCKET_NAME ?? 'meetings',
        fileKey: recording.fileKey,
        uploadId: body.uploadId,
        partNumber: body.partNumber,
    });

    return url;
};

export const abortMultipartUploadService = async (
    body: z.infer<typeof abortMultipartUploadSchema>,
    meetingId: string,
    userId: string,
) => {
    const ownedRecording = await findOwnedRecordingForUpload(body.fileKey, meetingId, userId);

    const result = await abortMultipartUpload({
        client: getStorageClient(),
        bucket: env.S3_BUCKET_NAME ?? 'meetings',
        fileKey: ownedRecording.fileKey,
        uploadId: body.uploadId,
    });

    // Only an in-progress upload becomes FAILED. Completed uploads are left
    // untouched because abort is idempotent and may target a stale upload id.
    await recordingRepository.abortUploadingRecording(ownedRecording.id);

    return result;
};

export const listMultipartUploadPartsService = async (
    query: z.infer<typeof listMultipartUploadPartsSchema>,
    meetingId: string,
    userId: string,
) => {
    const ownedRecording = await findOwnedRecordingForUpload(query.fileKey, meetingId, userId);

    return listMultipartUploadParts({
        client: getStorageClient(),
        bucket: env.S3_BUCKET_NAME ?? 'meetings',
        fileKey: ownedRecording.fileKey,
        uploadId: query.uploadId,
    });
};

export const completeMultipartUploadService = async (
    body: z.infer<typeof completeMultipartUploadSchema>,
    meetingId: string,
    userId: string,
    correlationId?: string,
) => {
    const ownedRecording = await findOwnedRecordingForUpload(body.fileKey, meetingId, userId);

    // Completing is idempotent: if the client retries a complete that already
    // succeeded, MinIO rejects it with NoSuchUpload because the multipart
    // upload no longer exists. Verify the assembled object instead, and treat
    // it as success when the object is already present.
    try {
        await completeMultipartUpload({
            client: getStorageClient(),
            bucket: env.S3_BUCKET_NAME,
            fileKey: ownedRecording.fileKey,
            uploadId: body.uploadId,
            parts: body.parts,
        });
    } catch (error) {
        const check = await headRecording({
            client: getStorageClient(),
            bucket: env.S3_BUCKET_NAME,
            fileKey: ownedRecording.fileKey,
        });

        if (!check.exists) {
            throw error;
        }
    }

    const head = await headRecording({
        client: getStorageClient(),
        bucket: env.S3_BUCKET_NAME,
        fileKey: ownedRecording.fileKey,
    });

    if (!head.exists) {
        throw new NotFoundException('Recording not found');
    }

    if (head.mimeType === undefined || head.size === undefined) {
        throw new InternalServerError('Recording metadata is incomplete');
    }

    if (!isValidMimeType(head.mimeType)) {
        throw new BadRequestException(
            'Unsupported object MIME type. Only audio/video recordings are allowed.',
        );
    }

    if (head.size > env.MAX_UPLOAD_BYTES) {
        throw new BadRequestException(
            `Recording exceeds the maximum upload size of ${env.MAX_UPLOAD_BYTES} bytes.`,
        );
    }

    const temporaryMedia = await downloadRecordingToTemp(ownedRecording.fileKey);

    try {
        await validateMediaFile(temporaryMedia.filePath, {
            maxDurationSeconds: env.MAX_MEETING_DURATION_SECONDS,
            maxBytes: env.MAX_UPLOAD_BYTES,
            timeoutMs: env.MEDIA_VALIDATION_TIMEOUT_MS,
            decodeSeconds: env.MEDIA_DECODE_SECONDS,
        });
    } catch (error) {
        if (error instanceof InvalidMediaError) {
            await markInvalidMediaUpload({
                recordingId: ownedRecording.id,
                meetingId,
                fileKey: ownedRecording.fileKey,
                error,
                correlationId,
            });
            throw new UnprocessableEntityException(
                `Invalid media: ${error.message}`,
                ErrorCodeEnum.MEDIA_INVALID,
            );
        }
        throw error;
    } finally {
        await temporaryMedia.cleanup();
    }

    const recording = await recordingRepository.completeUploadRecording(ownedRecording.id, {
        mimeType: head.mimeType,
        size: head.size,
    });

    const job = await getMediaExtractionQueue().add(
        JOB_NAMES.EXTRACT_AUDIO,
        {
            recordingId: recording.id,
            correlationId,
            requestId: correlationId,
        },
        {
            jobId: `${recording.id}-extract-${randomUUID()}`,
        },
    );

    logger.info(
        {
            requestId: correlationId,
            correlationId,
            recordingId: recording.id,
            jobId: job.id,
            jobName: job.name,
        },
        'Media extraction job added',
    );

    return recording;
};

export const getMeetingStatusService = async (meetingId: string, userId: string) => {
    const meeting = await meetingRepository.findMeetingStatus(meetingId, userId);

    if (!meeting) {
        await auditDeniedMeetingAccess({ meetingId, userId, action: 'meeting.status_read' });
        throw new NotFoundException('Meeting not found');
    }

    return {
        meetingStatus: meeting.status,
        recordingStatus: meeting.recording?.status ?? null,
        intelligenceStatus: meeting.intelligence?.status ?? null,
        error: meeting.error ?? meeting.recording?.error ?? meeting.intelligence?.error ?? null,
        meetingError: meeting.error,
        recordingError: meeting.recording?.error ?? null,
        intelligenceError: meeting.intelligence?.error ?? null,
        processingStage: meeting.recording?.processingStage ?? null,
        failureCode: meeting.recording?.failureCode ?? null,
        attempt: meeting.recording?.attempt ?? null,
        maxAttempts: meeting.recording?.maxAttempts ?? null,
        nextRetryAt: meeting.recording?.nextRetryAt?.toISOString() ?? null,
        provider: meeting.recording?.provider ?? null,
        requestId: meeting.recording?.requestId ?? null,
    };
};

export const retryMeetingService = async (
    meetingId: string,
    userId: string,
    correlationId?: string,
) => {
    const status = await getMeetingStatusService(meetingId, userId);

    if (status.failureCode === 'INVALID_MEDIA') {
        throw new UnprocessableEntityException(
            'This recording is not a valid, decodable media file. Upload a new recording to continue.',
            ErrorCodeEnum.MEDIA_REUPLOAD_REQUIRED,
        );
    }

    const attemptId = randomUUID();
    const job = await getMaintenanceQueue().add(
        JOB_NAMES.RETRY_PROCESSING,
        { meetingId, attemptId, correlationId, requestId: correlationId },
        { jobId: `${meetingId}-retry-${attemptId}` },
    );

    return {
        meetingId,
        jobId: job.id,
        status: 'queued' as const,
    };
};

export const updateMeetingTypeService = async (
    body: z.infer<typeof updateMeetingTypeSchema>,
    meetingId: string,
    userId: string,
    correlationId?: string,
) => {
    await getMeetingService(meetingId, userId);

    const meeting = await meetingRepository.updateMeetingType(meetingId, body.type as MeetingType);

    const attemptId = randomUUID();
    const job = await getMaintenanceQueue().add(
        JOB_NAMES.REBUILD_MEETING_TYPE,
        {
            meetingId,
            meetingType: body.type,
            attemptId,
            correlationId,
            requestId: correlationId,
        },
        { jobId: `${meetingId}-type-${attemptId}` },
    );

    return {
        meeting,
        jobId: job.id,
        status: 'queued' as const,
    };
};
