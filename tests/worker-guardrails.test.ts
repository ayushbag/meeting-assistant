import assert from 'node:assert/strict';
import { test } from 'vitest';

process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.GEMINI_MODEL ??= 'gemini-test';
process.env.GEMINI_SPEECH_MODEL ??= 'gemini-test';
process.env.GEMINI_EMBEDDING_MODEL ??= 'embedding-test';
process.env.S3_REGION ??= 'us-east-1';
process.env.S3_ACCESS_KEY ??= 'test';
process.env.S3_SECRET_KEY ??= 'test';
process.env.S3_BUCKET_NAME ??= 'test';
process.env.QDRANT_URL ??= 'http://localhost:6333';
process.env.QDRANT_COLLECTION ??= 'test';
process.env.MAX_MEETING_DURATION_SECONDS = '18000';
process.env.MAX_TRANSCRIPTION_AUDIO_BYTES = '1024';
process.env.AI_QUOTA_BASE_DELAY_MS = '400';
process.env.AI_RETRY_MAX_DELAY_MS = '1000';

// Required after env defaults are set: these modules parse app.config at import time.
const { isUsableTranscript } = await import('../apps/worker/src/utils/transcript.js');
const {
    assertAudioSizeWithinLimit,
    assertMeetingDurationWithinLimit,
} = await import('../apps/worker/src/services/audio-guardrails.js');
const { AiPipelineError, getAiBackoffDelay } = await import('../apps/worker/src/services/ai-error.service.js');
const { AIProviderError } = await import('../packages/ai/src/errors.js');

test('unusable transcripts never pass the worker gate', () => {
    assert.equal(isUsableTranscript(''), false);
    assert.equal(isUsableTranscript('   \n '), false);
    assert.equal(isUsableTranscript('x'.repeat(19)), false);
    assert.equal(isUsableTranscript('x'.repeat(20)), true);
});

test('over-long meetings fail permanently before any provider call', () => {
    assert.doesNotThrow(() => assertMeetingDurationWithinLimit(17_999));
    assert.throws(
        () => assertMeetingDurationWithinLimit(18_001),
        (error: unknown) =>
            error instanceof AiPipelineError &&
            error.code === 'MEETING_TOO_LONG' &&
            error.kind === 'permanent',
    );
});

test('oversized extracted audio fails before upload', () => {
    assert.doesNotThrow(() => assertAudioSizeWithinLimit(1024));
    assert.throws(
        () => assertAudioSizeWithinLimit(1025),
        (error: unknown) =>
            error instanceof AiPipelineError &&
            error.code === 'AUDIO_TOO_LARGE' &&
            error.kind === 'permanent',
    );
});

test('backoff is bounded and honors provider retry hints', () => {
    const random = Math.random;
    Math.random = () => 0.5;

    try {
        const noHint = getAiBackoffDelay(
            1,
            undefined,
            new AIProviderError({ provider: 'gemini', kind: 'quota', message: 'quota' }),
        );
        assert.equal(noHint, 300);

        const hinted = getAiBackoffDelay(
            1,
            undefined,
            new AIProviderError({
                provider: 'gemini',
                kind: 'rate-limit',
                message: 'rate limit',
                retryAfterMs: 800,
            }),
        );
        assert.equal(hinted, 800);

        const capped = getAiBackoffDelay(
            1,
            undefined,
            new AIProviderError({
                provider: 'gemini',
                kind: 'rate-limit',
                message: 'rate limit',
                retryAfterMs: 50_000,
            }),
        );
        assert.equal(capped, 1000);
    } finally {
        Math.random = random;
    }
});
