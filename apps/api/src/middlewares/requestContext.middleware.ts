import { randomUUID } from 'node:crypto';

import type { NextFunction, Request, Response } from 'express';
import { logger } from '@repo/logger';

/** Attach a stable request ID to headers, logs, and downstream job data. */
export const requestContext = (
    req: Request,
    res: Response,
    next: NextFunction,
): void => {
    const requestId = req.header('x-request-id')?.trim() || randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    const startedAt = Date.now();
    res.on('finish', () => {
        const fields = {
            requestId,
            method: req.method,
            path: req.originalUrl,
            statusCode: res.statusCode,
            durationMs: Date.now() - startedAt,
            metric: 'http_request',
        };

        if (res.statusCode >= 500) {
            logger.error(fields, 'HTTP request completed');
        } else if (res.statusCode >= 400) {
            logger.warn(fields, 'HTTP request completed');
        } else {
            logger.info(fields, 'HTTP request completed');
        }
    });

    next();
};
