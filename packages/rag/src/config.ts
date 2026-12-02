import 'dotenv/config';

import {
    createAI,
    createTextGenerationProvider,
    createTextProviderRouter,
    type AI,
    type TextGenerationConfig,
    type TextProviderEntry,
} from '@repo/ai';
import z from 'zod';

const envSchema = z.object({
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string(),
    GEMINI_SPEECH_MODEL: z.string(),
    GEMINI_EMBEDDING_MODEL: z.string(),
    OPENROUTER_API_KEY: z.string().optional(),
    OPENROUTER_MODEL: z.string().default('openrouter/free'),
    OPENROUTER_BASE_URL: z.url().default('https://openrouter.ai/api/v1'),
    OPENROUTER_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
    QDRANT_URL: z.url(),
    QDRANT_COLLECTION: z.string(),
    RAG_SCORE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.35),
    RAG_TOP_K: z.coerce.number().int().positive().default(5),
});

const env = envSchema.parse(process.env);

export const embeddingConfig = {
    model: env.GEMINI_EMBEDDING_MODEL,
    outputDimensionality: 768,
};

export const qdrantConfig = {
    url: env.QDRANT_URL,
    collection: env.QDRANT_COLLECTION,
    vectorSize: embeddingConfig.outputDimensionality,
};

export const retrievalConfig = {
    scoreThreshold: env.RAG_SCORE_THRESHOLD,
    topK: env.RAG_TOP_K,
};

const geminiTextConfig: TextGenerationConfig = {
    provider: 'gemini',
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
};

const textProviders: TextProviderEntry[] = [
    {
        name: 'gemini',
        provider: createTextGenerationProvider(geminiTextConfig),
        config: geminiTextConfig,
    },
];

if (env.OPENROUTER_API_KEY) {
    const openRouterTextConfig: TextGenerationConfig = {
        provider: 'openrouter',
        apiKey: env.OPENROUTER_API_KEY,
        model: env.OPENROUTER_MODEL,
        baseUrl: env.OPENROUTER_BASE_URL,
        timeoutMs: env.OPENROUTER_TIMEOUT_MS,
    };
    textProviders.push({
        name: 'openrouter',
        provider: createTextGenerationProvider(openRouterTextConfig),
        config: openRouterTextConfig,
    });
}

const baseAI = createAI({
    textGeneration: geminiTextConfig,
    speechToText: {
        provider: 'gemini',
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_SPEECH_MODEL,
    },
    embeddings: {
        provider: 'gemini',
        apiKey: env.GEMINI_API_KEY,
        model: embeddingConfig.model,
        outputDimensionality: embeddingConfig.outputDimensionality,
    },
});

export const ai: AI = {
    ...baseAI,
    text: createTextProviderRouter({ providers: textProviders }),
};
