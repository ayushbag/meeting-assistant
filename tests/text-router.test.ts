import assert from 'node:assert/strict';
import { test, vi } from 'vitest';

import { AIProviderError } from '../packages/ai/src/errors.js';
import {
    createTextProviderRouter,
    type TextProviderEntry,
    type TextRouterEvent,
} from '../packages/ai/src/text/router.js';
import type { GenerateTextResponse, TextGenerationProviderType } from '../packages/ai/src/text/types.js';

const entry = (
    name: TextGenerationProviderType,
    provider: {
        generateText: (request: { prompt: string }) => Promise<GenerateTextResponse>;
        generateStructured: (request: {
            prompt: string;
            jsonSchema: object;
        }) => Promise<GenerateTextResponse>;
    },
): TextProviderEntry => ({
    name,
    provider,
    config: { provider: name, model: `${name}-model` },
});

test('falls back to the next text provider after a retryable 429', async () => {
    const first = {
        generateText: vi.fn(async () => {
            throw Object.assign(new Error('Too Many Requests'), { status: 429 });
        }),
        generateStructured: vi.fn(),
    };
    const second = {
        generateText: vi.fn(async () => ({ text: 'fallback answer' })),
        generateStructured: vi.fn(),
    };
    const events: TextRouterEvent[] = [];

    const router = createTextProviderRouter({
        providers: [entry('gemini', first), entry('openrouter', second)],
        onEvent: (event) => events.push(event),
    });

    const response = await router.generateText({ prompt: 'hello' });

    assert.equal(response.text, 'fallback answer');
    assert.equal(response.provider, 'openrouter');
    assert.equal(response.model, 'openrouter-model');
    assert.equal(first.generateText.mock.calls.length, 1);
    assert.equal(second.generateText.mock.calls.length, 1);
    assert.ok(
        events.some(
            (event) =>
                event.kind === 'fallback' &&
                event.provider === 'openrouter' &&
                event.operation === 'text',
        ),
    );
});

test('permanent text provider errors short-circuit the chain', async () => {
    const first = {
        generateText: vi.fn(async () => {
            throw Object.assign(new Error('Unauthorized'), { status: 401 });
        }),
        generateStructured: vi.fn(),
    };
    const second = {
        generateText: vi.fn(async () => ({ text: 'must not be used' })),
        generateStructured: vi.fn(),
    };

    const router = createTextProviderRouter({
        providers: [entry('gemini', first), entry('openrouter', second)],
    });

    await assert.rejects(
        router.generateText({ prompt: 'hello' }),
        (error: unknown) =>
            error instanceof AIProviderError &&
            error.provider === 'gemini' &&
            error.kind === 'permanent',
    );
    assert.equal(second.generateText.mock.calls.length, 0);
});

test('empty text responses count as retryable and fall back', async () => {
    const first = {
        generateText: vi.fn(async () => ({ text: '   ' })),
        generateStructured: vi.fn(),
    };
    const second = {
        generateText: vi.fn(async () => ({ text: 'fallback answer' })),
        generateStructured: vi.fn(),
    };

    const router = createTextProviderRouter({
        providers: [entry('gemini', first), entry('openrouter', second)],
    });

    const response = await router.generateText({ prompt: 'hello' });

    assert.equal(response.text, 'fallback answer');
    assert.equal(second.generateText.mock.calls.length, 1);
});

test('all text providers failing produces a typed chain error', async () => {
    const first = {
        generateText: vi.fn(async () => {
            throw Object.assign(new Error('Service Unavailable'), { status: 503 });
        }),
        generateStructured: vi.fn(),
    };
    const second = {
        generateText: vi.fn(async () => {
            throw Object.assign(new Error('Bad Gateway'), { status: 502 });
        }),
        generateStructured: vi.fn(),
    };

    const router = createTextProviderRouter({
        providers: [entry('gemini', first), entry('openrouter', second)],
    });

    await assert.rejects(
        router.generateText({ prompt: 'hello' }),
        (error: unknown) =>
            error instanceof AIProviderError &&
            error.provider === 'text-chain' &&
            error.kind === 'transient' &&
            error.retryable,
    );
});

test('falls back for structured generation too', async () => {
    const first = {
        generateText: vi.fn(),
        generateStructured: vi.fn(async () => {
            throw Object.assign(new Error('Service Unavailable'), { status: 503 });
        }),
    };
    const second = {
        generateText: vi.fn(),
        generateStructured: vi.fn(async () => ({ text: '{"ok":true}' })),
    };

    const router = createTextProviderRouter({
        providers: [entry('gemini', first), entry('openrouter', second)],
    });

    const response = await router.generateStructured({
        prompt: 'return JSON',
        jsonSchema: { type: 'object' },
    });

    assert.equal(response.text, '{"ok":true}');
    assert.equal(second.generateStructured.mock.calls.length, 1);
});

test('a provider gate can skip the primary provider', async () => {
    const first = {
        generateText: vi.fn(async () => ({ text: 'must not be used' })),
        generateStructured: vi.fn(),
    };
    const second = {
        generateText: vi.fn(async () => ({ text: 'fallback answer' })),
        generateStructured: vi.fn(),
    };
    const acquire = vi.fn(async (provider: string) => ({
        allowed: provider !== 'gemini',
        waitMs: provider === 'gemini' ? 30_000 : 0,
        reason: provider === 'gemini' ? ('circuit-open' as const) : ('none' as const),
    }));

    const router = createTextProviderRouter({
        providers: [entry('gemini', first), entry('openrouter', second)],
        gate: {
            acquire,
            recordSuccess: vi.fn(async () => undefined),
            recordFailure: vi.fn(async () => undefined),
        },
    });

    const response = await router.generateText({ prompt: 'hello' });

    assert.equal(response.text, 'fallback answer');
    assert.equal(first.generateText.mock.calls.length, 0);
    assert.equal(second.generateText.mock.calls.length, 1);
});
