import assert from 'node:assert/strict';
import { afterEach, test, vi } from 'vitest';

import { AIProviderError } from '../packages/ai/src/errors.js';
import { createOpenRouterTextProvider } from '../packages/ai/src/text/providers/openrouter.provider.js';

const config = {
    provider: 'openrouter' as const,
    apiKey: 'test-key',
    model: 'openrouter/free',
    baseUrl: 'https://openrouter.test/api/v1',
    timeoutMs: 5_000,
};

afterEach(() => {
    vi.unstubAllGlobals();
});

test('sends a text request to OpenRouter and returns provider metadata', async () => {
    const fetchMock = vi.fn(async () =>
        new Response(
            JSON.stringify({
                choices: [{ message: { content: 'hello from OpenRouter' } }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const provider = createOpenRouterTextProvider(config);
    const response = await provider.generateText({ prompt: 'Say hello' });

    assert.equal(response.text, 'hello from OpenRouter');
    assert.equal(response.provider, 'openrouter');
    assert.equal(response.model, 'openrouter/free');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    assert.equal(url, 'https://openrouter.test/api/v1/chat/completions');
    assert.equal(init.method, 'POST');
    assert.equal((init.headers as Record<string, string>).Authorization, 'Bearer test-key');

    const body = JSON.parse(String(init.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
        response_format?: unknown;
    };
    assert.equal(body.model, 'openrouter/free');
    assert.deepEqual(body.messages, [{ role: 'user', content: 'Say hello' }]);
    assert.equal(body.response_format, undefined);
});

test('sends the JSON schema for structured requests', async () => {
    const fetchMock = vi.fn(async () =>
        new Response(
            JSON.stringify({
                choices: [{ message: { content: '{"meetingType":"business"}' } }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const schema = {
        type: 'object',
        properties: { meetingType: { type: 'string' } },
        required: ['meetingType'],
    };
    const provider = createOpenRouterTextProvider(config);
    const response = await provider.generateStructured({
        prompt: 'Classify this meeting',
        jsonSchema: schema,
        model: 'google/gemma-4-31b-it:free',
    });

    assert.equal(response.text, '{"meetingType":"business"}');
    assert.equal(response.model, 'google/gemma-4-31b-it:free');

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as {
        model: string;
        response_format?: {
            type: string;
            json_schema?: { schema?: unknown; strict?: boolean };
        };
    };
    assert.equal(body.model, 'google/gemma-4-31b-it:free');
    assert.equal(body.response_format?.type, 'json_schema');
    assert.equal(body.response_format?.json_schema?.strict, false);
    assert.deepEqual(body.response_format?.json_schema?.schema, schema);
});

test('strips markdown fences from structured JSON responses', async () => {
    vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
            new Response(
                JSON.stringify({
                    choices: [
                        {
                            message: {
                                content: '```json\n{"meetingType":"business"}\n```',
                            },
                        },
                    ],
                }),
                { status: 200, headers: { 'content-type': 'application/json' } },
            ),
        ),
    );

    const provider = createOpenRouterTextProvider(config);
    const response = await provider.generateStructured({
        prompt: 'Classify this meeting',
        jsonSchema: { type: 'object' },
    });

    assert.equal(response.text, '{"meetingType":"business"}');
});

test('converts OpenRouter rate limits into typed retryable errors', async () => {
    vi.stubGlobal(
        'fetch',
        vi.fn(async () =>
            new Response(JSON.stringify({ error: { message: 'Too many requests' } }), {
                status: 429,
                headers: {
                    'content-type': 'application/json',
                    'retry-after': '2',
                    'x-request-id': 'req-openrouter-429',
                },
            }),
        ),
    );

    const provider = createOpenRouterTextProvider(config);

    await assert.rejects(
        provider.generateText({ prompt: 'hello' }),
        (error: unknown) =>
            error instanceof AIProviderError &&
            error.provider === 'openrouter' &&
            error.kind === 'rate-limit' &&
            error.retryable &&
            error.retryAfterMs === 2_000 &&
            error.requestId === 'req-openrouter-429',
    );
});

test('classifies an invalid JSON response as permanent', async () => {
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('<html>not json</html>', { status: 200 })),
    );

    const provider = createOpenRouterTextProvider(config);

    await assert.rejects(
        provider.generateText({ prompt: 'hello' }),
        (error: unknown) =>
            error instanceof AIProviderError &&
            error.kind === 'permanent' &&
            error.retryable === false,
    );
});

test('requires an API key before calling OpenRouter', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const provider = createOpenRouterTextProvider({ ...config, apiKey: undefined });

    await assert.rejects(
        provider.generateText({ prompt: 'hello' }),
        (error: unknown) =>
            error instanceof AIProviderError &&
            error.provider === 'openrouter' &&
            error.kind === 'permanent',
    );
    assert.equal(fetchMock.mock.calls.length, 0);
});
