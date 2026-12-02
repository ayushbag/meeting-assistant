import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
    // Application
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().default(3000),
    BASE_PATH: z.string().default('/api'),

    // Authentication — JWT
    JWT_SECRET: z.string().min(1, 'JWT_SECRET is required'),
    JWT_REFRESH_SECRET: z.string().min(1, 'JWT_REFRESH_SECRET is required'),
    // Falls back to JWT_SECRET when unset so existing deployments keep working.
    JWT_EMAIL_SECRET: z.string().min(1).optional(),

    // Email verification and password reset
    EMAIL_FROM: z.string().min(1).default('no-reply@meetinglens.local'),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    EMAIL_VERIFICATION_TTL_MINUTES: z.coerce.number().int().positive().default(1440),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().default(30),

    // Request hardening
    JSON_BODY_LIMIT: z.string().default('1mb'),
    AUTH_RATE_LIMIT_WINDOW_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(15 * 60 * 1000),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
    EXPENSIVE_RATE_LIMIT_WINDOW_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(60 * 1000),
    EXPENSIVE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),

    // OAuth
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    GOOGLE_CALLBACK_URL: z.string().url().optional(),

    // Frontend
    FRONTEND_ORIGIN: z.string().url(),

    // Shared Infrastructure
    REDIS_URL: z.string().url(),

    // AI
    GEMINI_API_KEY: z.string().optional(),
    OPENROUTER_API_KEY: z.string().optional(),
    OPENROUTER_MODEL: z.string().default('openrouter/free'),
    OPENROUTER_BASE_URL: z.url().default('https://openrouter.ai/api/v1'),
    OPENROUTER_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),

    // Object Storage (MinIO / AWS S3)
    // S3_ENDPOINT is only set for S3-compatible services like MinIO.
    // Leave it unset in production to use real AWS S3 (D6).
    S3_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string(),
    S3_ACCESS_KEY: z.string(),
    S3_SECRET_KEY: z.string(),
    S3_BUCKET_NAME: z.string(),
    S3_FORCE_PATH_STYLE: z.string().default('true'),

    // Uploads are capped after completion using authoritative object metadata.
    MAX_UPLOAD_BYTES: z.coerce
        .number()
        .int()
        .positive()
        .default(500 * 1024 * 1024),
    MAX_MEETING_DURATION_SECONDS: z.coerce.number().int().positive().default(18_000),

    // Results and chat must not expose artifacts built from unusable transcripts.
    MIN_TRANSCRIPT_CHARS: z.coerce.number().int().nonnegative().default(20),

    // Bounds for pre-queue media validation on the API host.
    MEDIA_VALIDATION_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
    MEDIA_DECODE_SECONDS: z.coerce.number().int().positive().default(3),
});

export const env = envSchema.parse(process.env);
