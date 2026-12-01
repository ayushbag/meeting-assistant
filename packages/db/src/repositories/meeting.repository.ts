import { prisma } from '../client.js';
import { MeetingStatus } from '../index.js';
import type { MeetingType, Prisma } from '../index.js';

export const createMeeting = (data: { title: string; description?: string; createdById: string }) =>
    prisma.meeting.create({
        data: {
            title: data.title,
            description: data.description,
            createdById: data.createdById,
        },
        select: {
            id: true,
            title: true,
            description: true,
            status: true,
            createdAt: true,
        },
    });

export const listMeetingsPaged = (options: {
    where: Prisma.MeetingWhereInput;
    skip: number;
    take: number;
    orderBy: Prisma.MeetingOrderByWithRelationInput[];
}) =>
    prisma.$transaction([
        prisma.meeting.findMany({
            where: options.where,
            skip: options.skip,
            take: options.take,
            orderBy: options.orderBy,
            select: {
                id: true,
                title: true,
                description: true,
                status: true,
                type: true,
                createdAt: true,
                updatedAt: true,
            },
        }),
        prisma.meeting.count({ where: options.where }),
    ]);

export const findOwnedMeeting = (meetingId: string, userId: string) =>
    prisma.meeting.findFirst({
        where: {
            id: meetingId,
            createdById: userId,
        },
    });

export const findOwnedMeetingId = (meetingId: string, userId: string) =>
    prisma.meeting.findFirst({
        where: {
            id: meetingId,
            createdById: userId,
        },
        select: { id: true },
    });

export const findOwnedMeetingForChat = (meetingId: string, userId: string) =>
    prisma.meeting.findFirst({
        where: {
            id: meetingId,
            createdById: userId,
        },
        select: { id: true, status: true },
    });

/** Completed meetings owned by the user; the only safe scope for search. */
export const findOwnedMeetingIdsForSearch = (userId: string) =>
    prisma.meeting.findMany({
        where: {
            createdById: userId,
            status: MeetingStatus.COMPLETED,
        },
        select: { id: true },
    });

export const updateMeetingDetails = (
    meetingId: string,
    data: { title?: string; description?: string },
) =>
    prisma.meeting.update({
        where: { id: meetingId },
        data: {
            ...(data.title !== undefined && { title: data.title }),
            ...(data.description !== undefined && { description: data.description }),
        },
    });

export const deleteMeeting = (id: string) =>
    prisma.meeting.delete({
        where: { id },
        select: {
            id: true,
            title: true,
        },
    });

export const findMeetingStatus = (meetingId: string, userId: string) =>
    prisma.meeting.findFirst({
        where: {
            id: meetingId,
            createdById: userId,
        },
        select: {
            status: true,
            error: true,
            recording: {
                select: {
                    status: true,
                    error: true,
                    processingStage: true,
                    failureCode: true,
                    attempt: true,
                    maxAttempts: true,
                    nextRetryAt: true,
                    provider: true,
                    requestId: true,
                },
            },
            intelligence: {
                select: {
                    status: true,
                    error: true,
                },
            },
        },
    });

export const updateMeetingType = (meetingId: string, type: MeetingType) =>
    prisma.meeting.update({
        where: { id: meetingId },
        data: { type },
        select: {
            id: true,
            title: true,
            type: true,
            status: true,
        },
    });

export const findMeetingOwner = (meetingId: string) =>
    prisma.meeting.findUnique({
        where: { id: meetingId },
        select: { createdById: true },
    });

export const updateMeetingStatus = (
    meetingId: string,
    status: MeetingStatus,
    error: string | null,
) =>
    prisma.meeting.update({
        where: { id: meetingId },
        data: { status, error },
    });

export const findMeetingForRebuild = (meetingId: string) =>
    prisma.meeting.findUnique({
        where: { id: meetingId },
        select: {
            transcript: { select: { content: true } },
            recording: { select: { id: true } },
            intelligence: {
                select: { goal: true, language: true, confidence: true },
            },
        },
    });

export const findMeetingForRetry = (meetingId: string) =>
    prisma.meeting.findUnique({
        where: { id: meetingId },
        include: {
            recording: true,
            transcript: true,
            intelligence: true,
            summary: true,
        },
    });
