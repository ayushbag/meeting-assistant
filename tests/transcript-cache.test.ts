import assert from 'node:assert/strict';
import { test } from 'vitest';

import {
    buildTranscriptCacheKey,
    isTranscriptCacheCurrent,
} from '../apps/worker/src/services/transcription/cache-key.js';

const audioSha256 = 'a'.repeat(64);
const version = {
    provider: 'gemini',
    model: 'gemini-3.1-flash-lite',
    promptVersion: 'speech-transcribe-v1',
};

test('cache key is deterministic for audio and provider versions', () => {
    assert.equal(
        buildTranscriptCacheKey(audioSha256, version),
        buildTranscriptCacheKey(audioSha256, { ...version }),
    );

    assert.notEqual(
        buildTranscriptCacheKey(audioSha256, version),
        buildTranscriptCacheKey('b'.repeat(64), version),
    );
});

test('matching audio and provider versions are reusable', () => {
    assert.equal(
        isTranscriptCacheCurrent(
            audioSha256,
            {
                audioSha256,
                provider: version.provider,
                model: version.model,
                promptVersion: version.promptVersion,
            },
            [version, { ...version, provider: 'groq' }],
        ),
        true,
    );
});

test('changed audio, model, or prompt version invalidates the cache', () => {
    const cached = {
        audioSha256,
        provider: version.provider,
        model: version.model,
        promptVersion: version.promptVersion,
    };

    assert.equal(
        isTranscriptCacheCurrent('b'.repeat(64), cached, [version]),
        false,
    );
    assert.equal(
        isTranscriptCacheCurrent(audioSha256, cached, [{ ...version, model: 'new-model' }]),
        false,
    );
    assert.equal(
        isTranscriptCacheCurrent(audioSha256, cached, [{ ...version, promptVersion: 'v2' }]),
        false,
    );
});
