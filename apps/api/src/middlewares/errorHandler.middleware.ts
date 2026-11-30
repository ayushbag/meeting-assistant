import type { ErrorRequestHandler, Response } from 'express';
import { logger } from '@repo/logger';
import { ZodError } from 'zod';
import { HTTPSTATUS } from '../config/http.config.js';
import { AppError } from '../utils/app-error.js';
import { ErrorCodeEnum } from '../enums/error-code.enum.js';

export const formatZodError = (res: Response, error: ZodError, requestId?: string) => {
    const errors = error?.issues?.map((err) => ({
        field: err.path.join('.'),
        message: err.message,
    }));

    return res.status(HTTPSTATUS.BAD_REQUEST).json({
        message: 'Validation failed',
        error: errors,
        errorCode: ErrorCodeEnum.VALIDATION_ERROR,
        requestId,
    });
};

export const errorHandler: ErrorRequestHandler = (error, req, res, next): void => {
    // Express requires four parameters to recognise this as an error handler.
    void next;

    const isTooLarge =
        typeof error === 'object' &&
        error !== null &&
        'type' in error &&
        (error as { type?: string }).type === 'entity.too.large';
    const loggedStatus =
        error instanceof AppError
            ? error.statusCode
            : isTooLarge
              ? HTTPSTATUS.PAYLOAD_TOO_LARGE
              : error instanceof SyntaxError
                ? HTTPSTATUS.BAD_REQUEST
                : HTTPSTATUS.INTERNAL_SERVER_ERROR;

    // Internal details stay in logs; clients only receive stable envelopes.
    logger.error(
        {
            err: error,
            path: req.path,
            requestId: req.requestId,
            statusCode: loggedStatus,
        },
        'Request failed',
    );

    if (isTooLarge) {
        res.status(HTTPSTATUS.PAYLOAD_TOO_LARGE).json({
            message: 'Request body is too large.',
            errorCode: ErrorCodeEnum.VALIDATION_ERROR,
            requestId: req.requestId,
        });
        return;
    }

    if (error instanceof SyntaxError) {
        res.status(HTTPSTATUS.BAD_REQUEST).json({
            message: 'Invalid JSON format. Please check your request body.',
            errorCode: ErrorCodeEnum.VALIDATION_ERROR,
            requestId: req.requestId,
        });
        return;
    }

    if (error instanceof ZodError) {
        formatZodError(res, error, req.requestId);
        return;
    }

    if (error instanceof AppError) {
        // AppError messages are safe for 4xx responses, but a 500 must never
        // expose an internal message even when it came from an AppError.
        const serverError = error.statusCode >= HTTPSTATUS.INTERNAL_SERVER_ERROR;
        res.status(error.statusCode).json({
            message: serverError ? 'Internal Server Error' : error.message,
            errorCode: serverError ? ErrorCodeEnum.INTERNAL_SERVER_ERROR : error.errorCode,
            requestId: req.requestId,
        });
        return;
    }

    res.status(HTTPSTATUS.INTERNAL_SERVER_ERROR).json({
        message: 'Internal Server Error',
        errorCode: ErrorCodeEnum.INTERNAL_SERVER_ERROR,
        requestId: req.requestId,
    });
};
