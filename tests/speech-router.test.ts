import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';

import { AIProviderError } from '../packages/ai/src/errors.js';
import { createSpeechProviderRouter, type AudioChunker, type SpeechRouterEvent } from '../packages/ai/src/speech/router.js';
import { createFakeSpeechProvider } from '../packages/ai/src/speech/providers/fake.provider.js';
import type { SpeechProviderEntry } from '../packages/ai/src/speech/router.js';

let tempDir: string;
let audioPath: string;

beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'meetinglens-router-'));
    audioPath = join(tempDir, 'audio.wav');
    await writeFile(audioPath, Buffer.alloc(44 + 32000));
});

afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
});

const entry = (
    name: 'gemini' | 'groq',
    provider: ReturnType<typeof createFakeSpeechProvider>['provider'],
    maxFileBytes?: number,
): SpeechProviderEntry => ({
    name,
    provider,
    config: { provider: name, model: `${name}-model`, maxFileBytes },
});

const request = () => ({ audioPath, mimeType: 'audio/wav' });

test('falls back to the next free provider after a retryable 429', async () => {
    const first = createFakeSpeechProvider({
        error: Object.assign(new Error('Too Many Requests'), { status: 429 }),
    });
    const second = createFakeSpeechProvider({ text: 'fallback transcript' });
    const events: SpeechRouterEvent[] = [];

    const router = createSpeechProviderRouter({
        providers: [entry('gemini', first.provider), entry('groq', second.provider)],
        onEvent: (event) => events.push(event),
    });

    const response = await router.transcribe(request());

    assert.equal(response.text, 'fallback transcript');
    assert.equal(first.calls.count, 1);
    assert.equal(second.calls.count, 1);
    assert.ok(events.some((event) => event.kind === 'fallback' && event.provider === 'groq'));
});

test('permanent provider errors short-circuit the chain', async () => {
    const first = createFakeSpeechProvider({
        error: Object.assign(new Error('Invalid audio format'), { status: 400 }),
    });
    const second = createFakeSpeechProvider({ text: 'must not be used' });

    const router = createSpeechProviderRouter({
        providers: [entry('gemini', first.provider), entry('groq', second.provider)],
    });

    await assert.rejects(
        router.transcribe(request()),
        (error: unknown) => error instanceof AIProviderError && error.kind === 'permanent',
    );
    assert.equal(second.calls.count, 0);
});

test('all providers down produces a typed retryable chain error', async () => {
    const first = createFakeSpeechProvider({
        error: Object.assign(new Error('Service Unavailable'), { status: 503 }),
    });
    const second = createFakeSpeechProvider({
        error: Object.assign(new Error('Bad Gateway'), { status: 502 }),
    });

    const router = createSpeechProviderRouter({
        providers: [entry('gemini', first.provider), entry('groq', second.provider)],
    });

    await assert.rejects(
        router.transcribe(request()),
        (error: unknown) =>
            error instanceof AIProviderError &&
            error.provider === 'chain' &&
            error.kind === 'transient' &&
            error.retryable,
    );
    assert.equal(first.calls.count, 1);
    assert.equal(second.calls.count, 1);
});

test('chunk responses merge with correct timestamp offsets', async () => {
    const first = createFakeSpeechProvider({
        text: 'first chunk',
        segments: [{ start: 0.5, end: 1.5, text: 'first', speaker: 'Speaker 1' }],
    });
    let cleaned = false;

    const chunker: AudioChunker = {
        async chunk() {
            return [
                {
                    audioPath,
                    mimeType: 'audio/wav',
                    audioSeconds: 10,
                    startOffsetSeconds: 0,
                },
                {
                    audioPath,
                    mimeType: 'audio/wav',
                    audioSeconds: 10,
                    startOffsetSeconds: 60,
                },
            ];
        },
        async cleanup() {
            cleaned = true;
        },
    };

    const router = createSpeechProviderRouter({
        providers: [entry('gemini', first.provider, 1)],
        chunker,
    });

    const response = await router.transcribe(request());

    assert.equal(response.text, 'first chunk\nfirst chunk');
    assert.equal(response.segments?.length, 2);
    assert.equal(response.segments?.[1]?.start, 60.5);
    assert.equal(response.segments?.[1]?.speaker, 'Speaker 2');
    assert.match(
        first.calls.requests[1]?.metadata?.promptSuffix ?? '',
        /Continue speaker labels from Speaker 2/,
    );
    assert.equal(first.calls.count, 2);
    assert.equal(cleaned, true);
});
