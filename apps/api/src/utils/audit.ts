import { createHash } from 'node:crypto';
import { prisma } from '@repo/db';
import { logger } from '@repo/logger';

type AuditDetailValue = string | number | boolean | null | undefined;

const log = (level: 'info' | 'warn', event: string, details: Record<string, AuditDetailValue>) => {
    const payload = { audit: true, event, ...details };

    if (level === 'warn') {
        logger.warn(payload, `Audit event: ${event}`);
        return;
    }

    logger.info(payload, `Audit event: ${event}`);
};

/** Hash an email so failed-auth audit logs do not store raw addresses. */
export const hashEmail = (email: string): string =>
    createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 16);

export const logAuthEvent = (
    event: string,
    details: Record<string, AuditDetailValue> = {},
): void => {
    log('info', event, details);
};

/**
 * A meeting lookup that returned no row can mean either a missing resource or
 * a different user's resource. Record the latter without changing the public
 * 404 response.
 */
export const auditDeniedMeetingAccess = async ({
    meetingId,
    userId,
    action,
}: {
    meetingId: string;
    userId: string;
    action: string;
}): Promise<void> => {
    try {
        const meeting = await prisma.meeting.findUnique({
            where: { id: meetingId },
            select: { createdById: true },
        });

        if (!meeting || meeting.createdById === userId) return;

        log('warn', 'access.cross_user_denied', { meetingId, userId, action });
    } catch (error) {
        logger.warn(
            { err: error, meetingId, userId, action },
            'Failed to record cross-user access audit',
        );
    }
};
