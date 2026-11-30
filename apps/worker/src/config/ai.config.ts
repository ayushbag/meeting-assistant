import {
    createAI,
    createGeminiSpeechProvider,
    createGroqSpeechProvider,
    createProviderBudgetGuard,
    createProviderCircuitBreaker,
    createProviderGate,
    createProviderRateLimiter,
    createSpeechProviderRouter,
    type AI,
    type ProviderResilienceConfig,
    type RedisLike,
    SPEECH_PROMPT_VERSION,
    type SpeechProviderEntry,
} from '@repo/ai';
import { logger } from '@repo/logger';

import { env } from './app.config.js';
import { getRedisConnection } from './redis.config.js';
import { createWorkerAudioChunker } from '../services/transcription/chunker.js';
import { incrementMetric } from '../services/metrics.service.js';
import type { SpeechCacheVersion } from '../services/transcription/cache-key.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const MAX_RATE_WAIT_MS = 300_000;

const circuitBreakerConfig = {
    failureThreshold: env.AI_CIRCUIT_FAILURE_THRESHOLD,
    cooldownMs: env.AI_CIRCUIT_COOLDOWN_MS,
    halfOpenProbes: env.AI_CIRCUIT_HALF_OPEN_PROBES,
    successThreshold: env.AI_CIRCUIT_SUCCESS_THRESHOLD,
};

const resilienceConfig = (
    rpm: number,
    rpd: number,
    ash: number,
    asd: number,
): ProviderResilienceConfig => ({
    keyPrefix: env.AI_REDIS_KEY_PREFIX,
    requestsPerMinute: {
        capacity: rpm,
        refillPerSecond: rpm / 60,
        windowMs: 2 * MINUTE_MS,
        maxWaitMs: MAX_RATE_WAIT_MS,
    },
    audioSecondsPerHour: {
        capacity: ash,
        refillPerSecond: ash / 3600,
        windowMs: 2 * HOUR_MS,
        maxWaitMs: MAX_RATE_WAIT_MS,
    },
    dailyRequests: { limit: rpd, windowMs: DAY_MS },
    dailyAudioSeconds: { limit: asd, windowMs: DAY_MS },
    circuitBreaker: circuitBreakerConfig,
});

const resilienceConfigs: Record<string, ProviderResilienceConfig> = {
    gemini: resilienceConfig(env.GEMINI_RPM, env.GEMINI_RPD, env.GEMINI_ASH, env.GEMINI_ASD),
    groq: resilienceConfig(env.GROQ_RPM, env.GROQ_RPD, env.GROQ_ASH, env.GROQ_ASD),
};

const redis = getRedisConnection() as unknown as RedisLike;
const limiter = createProviderRateLimiter(redis, resilienceConfigs);
const budgets = createProviderBudgetGuard(redis, resilienceConfigs);
const breaker = createProviderCircuitBreaker(redis, resilienceConfigs, {
    onStateChange(provider, from, to) {
        logger.warn({ provider, from, to }, 'AI provider circuit state changed');
    },
});
const gate = createProviderGate(limiter, budgets, breaker);

const geminiSpeechConfig = {
    provider: 'gemini' as const,
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_SPEECH_MODEL,
};

const groqSpeechConfig = {
    provider: 'groq' as const,
    apiKey: env.GROQ_API_KEY,
    model: env.GROQ_STT_MODEL,
    language: env.GROQ_STT_LANGUAGE,
    maxFileBytes: env.GROQ_MAX_FILE_BYTES,
};

const speechProviders: SpeechProviderEntry[] = [
    {
        name: 'gemini',
        provider: createGeminiSpeechProvider(geminiSpeechConfig),
        config: geminiSpeechConfig,
    },
];

if (env.GROQ_API_KEY) {
    speechProviders.push({
        name: 'groq',
        provider: createGroqSpeechProvider(groqSpeechConfig),
        config: groqSpeechConfig,
    });
}

/** Versions that make a stored transcript reusable without a provider call. */
export const getTranscriptionCacheVersions = (): SpeechCacheVersion[] =>
    speechProviders.map(({ name, config }) => ({
        provider: name,
        model: config.model,
        promptVersion: SPEECH_PROMPT_VERSION,
    }));

const baseAI = createAI({
    textGeneration: {
        provider: 'gemini',
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODEL,
    },
    speechToText: geminiSpeechConfig,
    embeddings: {
        provider: 'gemini',
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_EMBEDDING_MODEL,
        outputDimensionality: 768,
    },
});

export const ai: AI = {
    ...baseAI,
    speech: createSpeechProviderRouter({
        providers: speechProviders,
        gate,
        chunker: createWorkerAudioChunker(),
        chunkConcurrency: 2,
        onEvent(event) {
            incrementMetric(`ai_provider_${event.kind}`, {
                provider: event.provider,
                ...(event.error?.kind ? { kind: event.error.kind } : {}),
            });
            const fields = {
                provider: event.provider,
                routerEvent: event.kind,
                requestId: event.requestId,
                correlationId: event.correlationId,
                meetingId: event.meetingId,
                routerMessage: event.message,
                waitMs: event.waitMs,
                errorKind: event.error?.kind,
                errorMessage: event.error?.message,
            };

            if (event.kind === 'failure' || event.kind === 'skipped') {
                logger.warn(fields, 'AI provider event');
            } else {
                logger.info(fields, 'AI provider event');
            }
        },
    }),
};
