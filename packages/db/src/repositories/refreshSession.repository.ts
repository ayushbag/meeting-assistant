import { prisma } from '../client.js';

export const createRefreshSession = (data: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
}) =>
    prisma.refreshSession.create({
        data: {
            userId: data.userId,
            tokenHash: data.tokenHash,
            expiresAt: data.expiresAt,
        },
    });

export const revokeActiveSessions = (userId: string) =>
    prisma.refreshSession.updateMany({
        where: {
            userId,
            revokedAt: null,
        },
        data: {
            revokedAt: new Date(),
        },
    });

export const findSessionByTokenHash = (tokenHash: string) =>
    prisma.refreshSession.findUnique({
        where: { tokenHash },
    });

export const findSessionUserIdByTokenHash = (tokenHash: string) =>
    prisma.refreshSession.findUnique({
        where: { tokenHash },
        select: { userId: true },
    });

export const rotateActiveSession = (sessionId: string) =>
    prisma.refreshSession.updateMany({
        where: {
            id: sessionId,
            revokedAt: null,
        },
        data: {
            revokedAt: new Date(),
        },
    });

export const revokeSessionByTokenHash = (tokenHash: string) =>
    prisma.refreshSession.updateMany({
        where: {
            tokenHash,
            revokedAt: null,
        },
        data: {
            revokedAt: new Date(),
        },
    });
