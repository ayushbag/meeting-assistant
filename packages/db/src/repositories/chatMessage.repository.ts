import { prisma } from '../client.js';
import type { ChatRole, Prisma } from '../index.js';

export const findRecentChatTurns = (meetingId: string, limit: number) =>
    prisma.chatMessage.findMany({
        where: { meetingId },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: { role: true, message: true },
    });

export const findChatHistory = (meetingId: string) =>
    prisma.chatMessage.findMany({
        where: { meetingId },
        orderBy: { createdAt: 'asc' },
        select: {
            id: true,
            role: true,
            message: true,
            citations: true,
            createdAt: true,
        },
    });

export const createChatTurnPair = (data: {
    meetingId: string;
    question: string;
    answer: string;
    citations: Prisma.InputJsonValue;
}) =>
    prisma.$transaction([
        prisma.chatMessage.create({
            data: {
                meetingId: data.meetingId,
                role: 'USER' as ChatRole,
                message: data.question,
            },
            select: { id: true },
        }),
        prisma.chatMessage.create({
            data: {
                meetingId: data.meetingId,
                role: 'ASSISTANT' as ChatRole,
                message: data.answer,
                citations: data.citations,
            },
            select: { id: true },
        }),
    ]);
