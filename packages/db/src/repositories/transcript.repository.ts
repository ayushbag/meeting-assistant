import { prisma } from '../client.js';

export const findTranscriptContent = (meetingId: string) =>
    prisma.transcript.findUnique({
        where: { meetingId },
        select: { content: true },
    });

export const findTranscriptResult = (meetingId: string) =>
    prisma.transcript.findUnique({
        where: { meetingId },
        select: {
            meetingId: true,
            content: true,
            createdAt: true,
            updatedAt: true,
        },
    });

export const findTranscriptCache = (meetingId: string) =>
    prisma.transcript.findUnique({
        where: { meetingId },
        select: {
            content: true,
            provider: true,
            model: true,
            promptVersion: true,
            audioSha256: true,
        },
    });

export const upsertTranscript = (
    meetingId: string,
    content: string,
    options: {
        provider?: string;
        model?: string;
        promptVersion?: string;
        audioSha256?: string;
    },
) =>
    prisma.transcript.upsert({
        where: { meetingId },
        create: {
            meetingId,
            content,
            provider: options.provider,
            model: options.model,
            promptVersion: options.promptVersion,
            audioSha256: options.audioSha256,
        },
        update: {
            content,
            provider: options.provider,
            model: options.model,
            promptVersion: options.promptVersion,
            audioSha256: options.audioSha256,
        },
    });
