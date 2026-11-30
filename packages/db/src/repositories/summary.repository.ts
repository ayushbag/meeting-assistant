import { prisma } from '../client.js';

export const findSummaryResult = (meetingId: string) =>
    prisma.summary.findUnique({
        where: { meetingId },
        select: {
            meetingId: true,
            markdown: true,
            promptVersion: true,
            model: true,
            createdAt: true,
            updatedAt: true,
        },
    });

export const upsertSummary = (
    meetingId: string,
    markdown: string,
    options: { promptVersion?: string; model?: string },
) =>
    prisma.summary.upsert({
        where: { meetingId },
        create: {
            meetingId,
            markdown,
            promptVersion: options.promptVersion,
            model: options.model,
        },
        update: {
            markdown,
            promptVersion: options.promptVersion,
            model: options.model,
        },
    });
