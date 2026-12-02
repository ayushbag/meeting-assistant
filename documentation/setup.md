# Local setup

This guide gets the web application, API, worker, and local infrastructure running on one machine.

## Prerequisites

- Node.js 18 or newer (`node --version`).
- pnpm 9.0.0 (`corepack enable` or install pnpm).
- Docker with Compose (`docker compose version`).
- `ffmpeg` and `ffprobe` available on `PATH`.
- A Gemini API key for AI jobs. An OpenRouter API key is optional and enables the free text-generation fallback. A Groq API key is optional and enables the transcription fallback.

## 1. Clone and create env files

```bash
git clone <repository-url> meetinglens
cd meetinglens

cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/worker/.env.example apps/worker/.env
cp apps/web/.env.example apps/web/.env
cp packages/db/.env.example packages/db/.env
cp packages/storage/.env.example packages/storage/.env
```

On Windows, use `copy` instead of `cp`.

Never commit these `.env` files. See [environment.md](environment.md) for what each one controls.

Add your Gemini key to both `apps/api/.env` and `apps/worker/.env`. Add a Groq key to `apps/worker/.env` only if you want the transcription fallback. Add a standard OpenRouter inference key to both files only if you want the free text-generation fallback; leave `OPENROUTER_MODEL=openrouter/free` unless you deliberately pin a free model. Management/provisioning keys are not accepted for inference. Keep keys out of logs and chat messages.

## 2. Start infrastructure

```bash
docker compose up -d
docker compose ps
```

This starts:

| Service       | URL                     | Purpose                                       |
| ------------- | ----------------------- | --------------------------------------------- |
| Postgres      | `localhost:5432`        | Application database                          |
| Redis         | `localhost:6379`        | Queue, rate limits, provider capacity buckets |
| MinIO API     | `http://localhost:9000` | S3-compatible object storage                  |
| MinIO console | `http://localhost:9001` | Bucket management                             |
| Qdrant        | `http://localhost:6333` | Meeting embeddings                            |

Open the MinIO console with `minioadmin` / `minioadmin` and create the `meetinglens` bucket if it does not already exist. The application does not create the bucket for you.

## 3. Install and prepare the database

```bash
pnpm install --frozen-lockfile
pnpm generate
pnpm --filter @repo/db migrate:deploy
pnpm --filter @repo/db migrate:diff
```

`migrate:diff` exits non-zero when migrations and the Prisma schema have drifted. `packages/db/prisma.config.ts` requires both `DATABASE_URL` and `SHADOW_DATABASE_URL` to be set; the shadow database only needs to exist for `migrate dev`, not for generate or `migrate:deploy`.

On Windows, use `pnpm.cmd` for every `pnpm` command.

## 4. Run the application

```bash
pnpm dev
```

This starts all packages through Turborepo. Useful URLs:

| URL                                  | Description          |
| ------------------------------------ | -------------------- |
| `http://localhost:5173`              | Web app              |
| `http://localhost:3000/api`          | API base path        |
| `http://localhost:3000/health/live`  | Process liveness     |
| `http://localhost:3000/health/ready` | Dependency readiness |

Readiness returns `503` when a dependency is unavailable. It is not mounted under `/api`.

## 5. First-use checklist

1. Register through the web app.
2. Verify the email. If SMTP is not configured, the verification link is written to the API log in development.
3. Upload a short audio or video file with a real audio stream.
4. Wait for the meeting to reach `COMPLETED`.
5. Open results and ask a chat question grounded in the transcript.
6. Confirm citation chips point to transcript sources.

Transcription failures stop the pipeline before summary, intelligence, embeddings, or chat indexing. A retry stays available when the failure is recoverable or quota-related.

## Verification gates

Always run:

```bash
pnpm check-types
pnpm lint
pnpm test
pnpm build
```

Integration and HTTP e2e suites are skipped by default. Enable them locally when the services above are running:

```bash
# macOS/Linux
RUN_INTEGRATION_TESTS=1 RUN_E2E_TESTS=1 \
E2E_API_URL=http://localhost:3000/api \
E2E_MEDIA_PATH=/path/to/sample.wav \
pnpm test
```

```powershell
# Windows PowerShell
$env:RUN_INTEGRATION_TESTS='1'
$env:RUN_E2E_TESTS='1'
$env:E2E_API_URL='http://localhost:3000/api'
$env:E2E_MEDIA_PATH='C:\path\to\sample.wav'
pnpm.cmd test
```

The e2e suite authenticates before calling protected endpoints and cleans up the meetings it creates.

## Clean-clone verification

Before a release, verify from a fresh checkout:

```bash
pnpm install --frozen-lockfile
pnpm check-types
pnpm lint
pnpm test
pnpm build
pnpm --filter @repo/db migrate:diff
```

Record the result in [deployment-log.md](deployment-log.md).
