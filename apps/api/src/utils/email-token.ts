import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/app.config.js';

export type EmailTokenPurpose = 'verify_email' | 'reset_password';

export type EmailTokenPayload = {
    userId: string;
    email: string;
    purpose: EmailTokenPurpose;
    version: string;
};

type SignedEmailTokenPayload = Omit<EmailTokenPayload, 'userId'> & {
    jti: string;
};

const getSecret = (): string => env.JWT_EMAIL_SECRET ?? env.JWT_SECRET;

const getTtlSeconds = (purpose: EmailTokenPurpose): number =>
    (purpose === 'verify_email'
        ? env.EMAIL_VERIFICATION_TTL_MINUTES
        : env.PASSWORD_RESET_TTL_MINUTES) * 60;

export const signEmailToken = (payload: EmailTokenPayload): string => {
    const body: SignedEmailTokenPayload = {
        email: payload.email,
        purpose: payload.purpose,
        version: payload.version,
        jti: randomUUID(),
    };

    return jwt.sign(body, getSecret(), {
        subject: payload.userId,
        expiresIn: getTtlSeconds(payload.purpose),
    });
};

export const verifyEmailToken = (
    token: string,
    expectedPurpose: EmailTokenPurpose,
): EmailTokenPayload => {
    const decoded = jwt.verify(token, getSecret());

    if (
        typeof decoded === 'string' ||
        typeof decoded.sub !== 'string' ||
        typeof decoded.email !== 'string' ||
        decoded.purpose !== expectedPurpose ||
        typeof decoded.version !== 'string'
    ) {
        throw new Error('Invalid email token');
    }

    return {
        userId: decoded.sub,
        email: decoded.email,
        purpose: decoded.purpose,
        version: decoded.version,
    };
};
