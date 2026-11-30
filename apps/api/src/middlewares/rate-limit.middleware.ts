import rateLimit, { type Options } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { env } from '../config/app.config.js';
import { getRedisConnection } from '../config/redis.config.js';
import { HTTPSTATUS } from '../config/http.config.js';
import { ErrorCodeEnum } from '../enums/error-code.enum.js';

type RedisReplyValue = boolean | number | string;

const sendCommand = (...args: string[]): Promise<RedisReplyValue | RedisReplyValue[]> => {
    const redis = getRedisConnection();
    const call = redis.call as unknown as (
        ...command: string[]
    ) => Promise<RedisReplyValue | RedisReplyValue[]>;
    return call.apply(redis, args);
};

const store = new RedisStore({
    sendCommand,
    prefix: 'meetinglens:rl:',
});

const rateLimitHandler: Options['handler'] = (req, res, next, options) => {
    void next;
    void options;
    res.status(HTTPSTATUS.TOO_MANY_REQUESTS).json({
        message: 'Too many requests. Please try again later.',
        errorCode: ErrorCodeEnum.RATE_LIMIT_EXCEEDED,
        requestId: req.requestId,
    });
};

const sharedOptions = {
    store,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: rateLimitHandler,
} as const;

const normalizeEmail = (value: unknown): string =>
    typeof value === 'string' ? value.trim().toLowerCase() : '';

/** Limits credential and account-recovery endpoints by IP plus email. */
export const authRateLimiter = rateLimit({
    ...sharedOptions,
    windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    limit: env.AUTH_RATE_LIMIT_MAX,
    identifier: 'auth',
    keyGenerator: (req) => `${req.ip ?? 'unknown'}:${normalizeEmail(req.body?.email)}`,
});

/**
 * Limits authenticated meeting routes by user rather than by shared IP. The
 * limit leaves room for multipart uploads and status polling in one minute.
 */
export const expensiveRateLimiter = rateLimit({
    ...sharedOptions,
    windowMs: env.EXPENSIVE_RATE_LIMIT_WINDOW_MS,
    limit: env.EXPENSIVE_RATE_LIMIT_MAX,
    identifier: 'expensive',
    keyGenerator: (req) => req.user?.userId ?? req.ip ?? 'unknown',
});
