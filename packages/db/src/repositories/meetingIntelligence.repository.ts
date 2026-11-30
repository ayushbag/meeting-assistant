import { prisma } from '../client.js';
import type { MeetingType, Prisma } from '../index.js';

export interface PersistIntelligenceInput {
    meetingId: string;
    classification: {
        confidence: number;
        goal: string;
        language: string;
    };
    resolvedMeetingType: Lowercase<MeetingType>;
    intelligence: Prisma.InputJsonValue;
    segmentCount: number;
    promptVersion?: string;
    model?: string;
    forcedMeetingType?: MeetingType;
}

export type IntelligenceStatusValue =
    | 'PENDING'
    | 'CLASSIFYING'
    | 'EXTRACTING'
    | 'MERGING'
    | 'READY'
    | 'FAILED';

export const findIntelligenceResult = (meetingId: string) =>
    prisma.meetingIntelligence.findUnique({
        where: { meetingId },
        select: {
            meetingId: true,
            meetingType: true,
            confidence: true,
            status: true,
            payload: true,
            promptVersion: true,
            model: true,
            error: true,
            createdAt: true,
            updatedAt: true,
        },
    });

export const findIntelligenceStatus = (meetingId: string) =>
    prisma.meetingIntelligence.findUnique({
        where: { meetingId },
        select: { status: true },
    });

export const findIntelligenceForIndexing = (meetingId: string) =>
    prisma.meetingIntelligence.findUnique({
        where: { meetingId },
        select: { status: true, goal: true, payload: true },
    });

export const createIntelligenceStatus = (meetingId: string) =>
    prisma.meetingIntelligence.upsert({
        where: { meetingId },
        create: {
            meetingId,
            status: 'PENDING',
        },
        update: {
            status: 'PENDING',
            error: null,
        },
    });

export const updateIntelligenceStatus = (meetingId: string, status: IntelligenceStatusValue) =>
    prisma.meetingIntelligence.update({
        where: { meetingId },
        data: { status },
    });

export const failIntelligence = (meetingId: string, error: string) =>
    prisma.meetingIntelligence.update({
        where: { meetingId },
        data: {
            status: 'FAILED',
            error,
        },
    });

export const resolveIntelligence = (input: PersistIntelligenceInput) => {
    const meetingType =
        input.forcedMeetingType ?? (input.resolvedMeetingType.toUpperCase() as MeetingType);

    return prisma.$transaction([
        prisma.meeting.update({
            where: { id: input.meetingId },
            data: { type: meetingType },
        }),
        prisma.meetingIntelligence.upsert({
            where: { meetingId: input.meetingId },
            create: {
                meetingId: input.meetingId,
                meetingType,
                confidence: input.classification.confidence,
                goal: input.classification.goal,
                language: input.classification.language,
                status: 'READY',
                payload: input.intelligence,
                promptVersion: input.promptVersion,
                model: input.model,
                segmentCount: input.segmentCount,
            },
            update: {
                meetingType,
                confidence: input.classification.confidence,
                goal: input.classification.goal,
                language: input.classification.language,
                status: 'READY',
                payload: input.intelligence,
                promptVersion: input.promptVersion,
                model: input.model,
                segmentCount: input.segmentCount,
                error: null,
            },
        }),
    ]);
};
