import 'dotenv/config';
import z from 'zod';

const envSchema = z.object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

    REDIS_URL: z.url(),

    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string(),
    GEMINI_SPEECH_MODEL: z.string(),

    GROQ_API_KEY: z.string().optional(),
    GROQ_STT_MODEL: z.string().default('whisper-large-v3-turbo'),
    GROQ_STT_LANGUAGE: z.string().optional(),
    GROQ_MAX_FILE_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024),

    // Free text-generation fallback. Leave the key empty to disable it.
    OPENROUTER_API_KEY: z.string().optional(),
    OPENROUTER_MODEL: z.string().default('openrouter/free'),
    OPENROUTER_BASE_URL: z.url().default('https://openrouter.ai/api/v1'),
    OPENROUTER_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
    OPENROUTER_RPM: z.coerce.number().int().positive().default(20),
    OPENROUTER_RPD: z.coerce.number().int().positive().default(50),

    // Cost guardrails. Defaults stay below Gemini/Groq free daily audio budgets.
    MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(500 * 1024 * 1024),
    MAX_MEETING_DURATION_SECONDS: z.coerce.number().int().positive().default(18_000),
    MAX_TRANSCRIPTION_AUDIO_BYTES: z.coerce
        .number()
        .int()
        .positive()
        .default(600 * 1024 * 1024),

    // S3_ENDPOINT is only set for S3-compatible services like MinIO.
    // Leave it unset in production to use real AWS S3 (D6).
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string(),
    S3_ACCESS_KEY: z.string(),
    S3_SECRET_KEY: z.string(),
    S3_BUCKET_NAME: z.string(),
    S3_FORCE_PATH_STYLE: z.string().default('true'),

    QDRANT_URL: z.url(),
    QDRANT_COLLECTION: z.string(),    

    GEMINI_EMBEDDING_MODEL: z.string(),

    // Transcripts at or above this many non-whitespace characters are eligible
    // for intelligence extraction. Shorter ones get an explicit empty payload.
    MIN_TRANSCRIPT_CHARS: z.coerce.number().int().nonnegative().default(20),

    // Bounded, jittered AI retry backoff. Provider retry hints are honored
    // within AI_RETRY_MAX_DELAY_MS.
    AI_QUOTA_BASE_DELAY_MS: z.coerce.number().int().positive().default(60_000),
    AI_TRANSIENT_BASE_DELAY_MS: z.coerce.number().int().positive().default(10_000),
    AI_PERMANENT_BASE_DELAY_MS: z.coerce.number().int().positive().default(5_000),
    AI_RETRY_MAX_DELAY_MS: z.coerce.number().int().positive().default(300_000),

    // Shared provider capacity controls. Defaults stay below Groq free-tier limits.
    AI_REDIS_KEY_PREFIX: z.string().min(1).default('meetinglens:ai'),
    GEMINI_RPM: z.coerce.number().int().positive().default(15),
    GEMINI_RPD: z.coerce.number().int().positive().default(1_800),
    GEMINI_ASH: z.coerce.number().int().positive().default(6_000),
    GEMINI_ASD: z.coerce.number().int().positive().default(24_000),
    GROQ_RPM: z.coerce.number().int().positive().default(15),
    GROQ_RPD: z.coerce.number().int().positive().default(1_800),
    GROQ_ASH: z.coerce.number().int().positive().default(6_000),
    GROQ_ASD: z.coerce.number().int().positive().default(24_000),
    AI_CIRCUIT_FAILURE_THRESHOLD: z.coerce.number().int().positive().default(5),
    AI_CIRCUIT_COOLDOWN_MS: z.coerce.number().int().positive().default(60_000),
    AI_CIRCUIT_HALF_OPEN_PROBES: z.coerce.number().int().positive().default(2),
    AI_CIRCUIT_SUCCESS_THRESHOLD: z.coerce.number().int().positive().default(2),

    // Bounds for the worker-side media recheck before audio extraction.
    MEDIA_VALIDATION_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
    MEDIA_DECODE_SECONDS: z.coerce.number().int().positive().default(3),
});

export const env = envSchema.parse(process.env);
