import assert from 'node:assert/strict';
import { test } from 'vitest';

import { AIProviderError, toAIProviderError } from '../packages/ai/src/errors.js';

const rateLimitError = Object.assign(new Error('Too Many Requests'), {
    status: 429,
    retryDelay: '500ms',
    requestId: 'req-429',
});

test('classifies 429 with retry hint and request id', () => {
    const error = toAIProviderError(rateLimitError, 'gemini');

    assert.equal(error.kind, 'rate-limit');
    assert.equal(error.retryable, true);
    assert.equal(error.retryAfterMs, 500);
    assert.equal(error.requestId, 'req-429');
});

test('classifies quota exhaustion separately from plain rate limits', () => {
    const error = toAIProviderError(
        Object.assign(new Error('RESOURCE_EXHAUSTED quota exceeded'), { status: 429 }),
        'gemini',
    );

    assert.equal(error.kind, 'quota');
    assert.equal(error.retryable, true);
});

test('classifies bare 500 and 503 as transient', () => {
    for (const status of [500, 503]) {
        const error = toAIProviderError({ status, message: 'Provider failed' }, 'groq');
        assert.equal(error.kind, 'transient');
        assert.equal(error.retryable, true);
        assert.equal(error.statusCode, status);
    }
});

test('classifies timeout and socket reset as transient', () => {
    for (const message of ['ETIMEDOUT', 'socket hang up', 'ECONNRESET']) {
        const error = toAIProviderError(new Error(message), 'gemini');
        assert.equal(error.kind, 'transient');
    }
});

test('classifies malformed provider responses as permanent', () => {
    const error = toAIProviderError(
        new SyntaxError('Unexpected token < in JSON at position 0'),
        'gemini',
    );

    assert.equal(error.kind, 'permanent');
    assert.equal(error.retryable, false);
});

test('preserves already typed provider errors', () => {
    const original = new AIProviderError({
        provider: 'groq',
        kind: 'quota',
        message: 'Daily audio budget exhausted',
    });

    assert.equal(toAIProviderError(original, 'gemini'), original);
});
