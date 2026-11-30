import assert from 'node:assert/strict';
import type { NextFunction, Request, Response } from 'express';
import { test } from 'vitest';

import { errorHandler } from '../apps/api/src/middlewares/errorHandler.middleware.js';
import { InternalServerError } from '../apps/api/src/utils/app-error.js';
import { signEmailToken, verifyEmailToken } from '../apps/api/src/utils/email-token.js';

type CapturedResponse = {
    statusCode?: number;
    body?: unknown;
    status: (code: number) => CapturedResponse;
    json: (body: unknown) => CapturedResponse;
};

const createResponse = (): CapturedResponse => {
    const response: CapturedResponse = {
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(body: unknown) {
            this.body = body;
            return this;
        },
    };
    return response;
};

const runErrorHandler = (error: unknown, response: CapturedResponse) => {
    const request = { path: '/probe', requestId: 'req-security' } as unknown as Request;
    const next = (() => undefined) as NextFunction;
    errorHandler(error, request, response as unknown as Response, next);
};

test('500 responses never echo internal error messages', () => {
    const response = createResponse();

    runErrorHandler(new InternalServerError('database secret leaked'), response);

    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.body, {
        message: 'Internal Server Error',
        errorCode: 'INTERNAL_SERVER_ERROR',
        requestId: 'req-security',
    });
});

test('generic 500 responses stay sanitised', () => {
    const response = createResponse();

    runErrorHandler(new Error('connection string: secret'), response);

    assert.equal(response.statusCode, 500);
    assert.equal(JSON.stringify(response.body).includes('connection string: secret'), false);
});

test('email tokens are bound to their purpose', () => {
    const payload = {
        userId: 'user-1',
        email: 'person@example.com',
        purpose: 'reset_password' as const,
        version: '2026-01-01T00:00:00.000Z',
    };

    const token = signEmailToken(payload);

    assert.deepEqual(verifyEmailToken(token, 'reset_password'), payload);
    assert.throws(() => verifyEmailToken(token, 'verify_email'));
});
