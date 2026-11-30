import { resolve } from 'node:path';

import { config } from 'dotenv';

// Load local service configuration for integration and HTTP tests. Explicit CI
// environment variables always win because dotenv does not override them.
for (const envFile of ['apps/api/.env', 'apps/worker/.env']) {
    config({ path: resolve(process.cwd(), envFile), quiet: true });
}

const defaults: Record<string, string> = {
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    JWT_SECRET: 'test-jwt-secret',
    JWT_REFRESH_SECRET: 'test-refresh-jwt-secret',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    REDIS_URL: 'redis://localhost:6379',
    S3_ENDPOINT: 'http://localhost:9000',
    S3_REGION: 'us-east-1',
    S3_ACCESS_KEY: 'test',
    S3_SECRET_KEY: 'test',
    S3_BUCKET_NAME: 'meetinglens-test',
    QDRANT_URL: 'http://localhost:6333',
    QDRANT_COLLECTION: 'meetinglens-test',
    GEMINI_MODEL: 'gemini-test',
    GEMINI_SPEECH_MODEL: 'gemini-test',
    GEMINI_EMBEDDING_MODEL: 'embedding-test',
};

for (const [key, value] of Object.entries(defaults)) {
    process.env[key] ??= value;
}
