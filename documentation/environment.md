# Environment configuration

MeetingLens uses per-package `.env` files. There is no single application-wide `.env` file. Copy each committed `*.env.example` to `.env` before running locally; see [setup.md](setup.md).

## File map

| File                    | Read by               | Purpose                                                                 |
| ----------------------- | --------------------- | ----------------------------------------------------------------------- |
| `.env`                  | Docker Compose        | Compose project name                                                    |
| `apps/api/.env`         | API process           | HTTP, auth, email, rate limits, DB, Redis, S3, Qdrant, media validation |
| `apps/worker/.env`      | Worker process        | DB, Redis, S3, Qdrant, Gemini, OpenRouter, Groq, guardrails, media validation |
| `apps/web/.env`         | Vite build/dev server | `VITE_API_BASE_URL`                                                     |
| `packages/db/.env`      | Prisma CLI            | `DATABASE_URL` for migrate/generate commands                            |
| `packages/storage/.env` | Documentation only    | Shared bucket reference; API and worker env files are authoritative     |

`.env` files are gitignored. Never commit real secrets.

## Root `.env`

```dotenv
COMPOSE_PROJECT_NAME=meetinglens
REPO_DIR=/srv/meetinglens/repo
RELEASES_DIR=/srv/meetinglens/releases
CURRENT_LINK=/srv/meetinglens/current
SHARED_ENV_DIR=/srv/meetinglens/shared-env
API_ORIGIN=http://127.0.0.1:3000
PM2_API_NAME=meetinglens-api
PM2_WORKER_NAME=meetinglens-worker
```

Compose credentials are currently defined inline in `docker-compose.yml`; the root file does not override them. `deploy/release.sh` reads release paths and process names from exported variables or `$SHARED_ENV_DIR/deploy.env`; copy these values there on the release host.

## API (`apps/api/.env`)

### Required

| Variable                                                        | Example                                                     | Notes                                       |
| --------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------- |
| `JWT_SECRET`                                                    | long random string                                          | Required. Signing secret for access tokens. |
| `JWT_REFRESH_SECRET`                                            | different long random string                                | Required. Should differ from `JWT_SECRET`.  |
| `FRONTEND_ORIGIN`                                               | `http://localhost:5173`                                     | Allowed browser origin.                     |
| `REDIS_URL`                                                     | `redis://localhost:6379`                                    | Rate-limit and queue connections.           |
| `DATABASE_URL`                                                  | `postgresql://postgres:postgres@localhost:5432/meetinglens` | Read through `@repo/db`.                    |
| `S3_REGION`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET_NAME` | see example                                                 | Object storage credentials.                 |

Generate secrets with a cryptographically random source, for example `openssl rand -hex 32`.

### Optional but commonly set

| Variable                                                          | Default                    | Notes                                                          |
| ----------------------------------------------------------------- | -------------------------- | -------------------------------------------------------------- |
| `NODE_ENV`                                                        | `development`              | `development`, `production`, or `test`.                        |
| `PORT`                                                            | `3000`                     | API listen port.                                               |
| `BASE_PATH`                                                       | `/api`                     | API route prefix. Health routes are outside it.                |
| `JWT_EMAIL_SECRET`                                                | falls back to `JWT_SECRET` | Signs purpose-bound email tokens.                              |
| `GEMINI_API_KEY`                                                  | unset                      | Needed for processing jobs; the API can boot without it.       |
| `OPENROUTER_API_KEY`                                              | unset                      | Optional free text-generation fallback; empty disables it.     |
| `OPENROUTER_MODEL`                                                | `openrouter/free`          | Free model/router used by the fallback.                        |
| `OPENROUTER_BASE_URL`                                             | `https://openrouter.ai/api/v1` | OpenAI-compatible OpenRouter endpoint.                     |
| `OPENROUTER_TIMEOUT_MS`                                           | `120000`                   | Per-request fallback timeout.                                  |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | unset                      | Google OAuth is optional.                                      |
| `S3_ENDPOINT`                                                     | unset                      | Set for MinIO; leave unset to use real AWS S3.                 |
| `S3_FORCE_PATH_STYLE`                                             | `true`                     | Keep `true` for MinIO.                                         |
| `MAX_UPLOAD_BYTES`                                                | `524288000`                | 500 MiB completed-object cap.                                  |
| `MIN_TRANSCRIPT_CHARS`                                            | `20`                       | Results/chat require at least this many transcript characters. |
| `MEDIA_VALIDATION_TIMEOUT_MS`                                     | `30000`                    | Timeout for pre-queue `ffprobe`/`ffmpeg` probes.               |
| `MEDIA_DECODE_SECONDS`                                            | `3`                        | Bounded audio decode sample; validation requires the binaries. |

### Email verification and reset

| Variable                                               | Default                      | Notes                                                           |
| ------------------------------------------------------ | ---------------------------- | --------------------------------------------------------------- |
| `EMAIL_FROM`                                           | `no-reply@meetinglens.local` | From address.                                                   |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | unset                        | When unset, verification/reset links are logged in development. |
| `EMAIL_VERIFICATION_TTL_MINUTES`                       | `1440`                       | Verification token lifetime.                                    |
| `PASSWORD_RESET_TTL_MINUTES`                           | `30`                         | Reset token lifetime.                                           |

Tokens are signed, purpose-bound, and single-use. Reuse returns an error.

### Rate limits

| Variable                         | Default  | Scope                                                                 |
| -------------------------------- | -------- | --------------------------------------------------------------------- |
| `AUTH_RATE_LIMIT_WINDOW_MS`      | `900000` | 15-minute auth window.                                                |
| `AUTH_RATE_LIMIT_MAX`            | `20`     | Per IP plus normalized email on auth routes.                          |
| `EXPENSIVE_RATE_LIMIT_WINDOW_MS` | `60000`  | One-minute window for meeting routes.                                 |
| `EXPENSIVE_RATE_LIMIT_MAX`       | `120`    | Per authenticated user; permits multipart uploads and status polling. |

Responses include `RateLimit-Policy` when rate limiting is active. A `429` returns `errorCode: RATE_LIMIT_EXCEEDED` and a request ID.

### Request hardening

`JSON_BODY_LIMIT` defaults to `1mb` and applies to JSON and urlencoded bodies. Multipart uploads are governed separately by object storage and `MAX_UPLOAD_BYTES`.

## Worker (`apps/worker/.env`)

The worker needs the same `DATABASE_URL`, `REDIS_URL`, S3, Qdrant, and Gemini settings as the API, plus:

| Variable                                               | Default                       | Notes                                                            |
| ------------------------------------------------------ | ----------------------------- | ---------------------------------------------------------------- |
| `GEMINI_API_KEY`                                       | empty                         | Primary provider; required for AI jobs.                          |
| `GROQ_API_KEY`                                         | empty                         | Optional Whisper fallback; empty disables it.                    |
| `GROQ_STT_MODEL`                                       | `whisper-large-v3-turbo`      | Free-tier fallback model.                                        |
| `GROQ_MAX_FILE_BYTES`                                  | `26214400`                    | Direct upload cap; larger audio is chunked with ffmpeg.          |
| `OPENROUTER_API_KEY`                                   | empty                         | Optional free text-generation fallback; empty disables it.      |
| `OPENROUTER_MODEL`                                     | `openrouter/free`             | Free model/router used by the text fallback.                    |
| `OPENROUTER_BASE_URL`                                  | `https://openrouter.ai/api/v1` | OpenAI-compatible OpenRouter endpoint.                         |
| `OPENROUTER_TIMEOUT_MS`                                | `120000`                      | Per-request fallback timeout.                                   |
| `OPENROUTER_RPM`, `OPENROUTER_RPD`                     | `20`, `50`                    | Free text fallback capacity controls.                           |
| `MIN_TRANSCRIPT_CHARS`                                 | `20`                          | Shorter transcripts are completed with an empty generic payload. |
| `MAX_UPLOAD_BYTES`                                     | `524288000`                   | Source object size guardrail; keep aligned with the API.         |
| `MAX_MEETING_DURATION_SECONDS`                         | `18000`                       | Worker duration guardrail.                                       |
| `MEDIA_VALIDATION_TIMEOUT_MS`                          | `30000`                       | Timeout for worker-side media rechecks.                          |
| `MEDIA_DECODE_SECONDS`                                 | `3`                           | Bounded decode sample; keep aligned with the API.                |
| `MAX_TRANSCRIPTION_AUDIO_BYTES`                        | `629145600`                   | Worker audio-size guardrail.                                     |
| `AI_*_BASE_DELAY_MS`, `AI_RETRY_MAX_DELAY_MS`          | see example                   | Bounded, jittered retry backoff.                                 |
| `AI_REDIS_KEY_PREFIX`                                  | `meetinglens:ai`              | Keys for shared provider capacity buckets.                       |
| `GEMINI_RPM`, `GEMINI_RPD`, `GEMINI_ASH`, `GEMINI_ASD` | `15`, `1800`, `6000`, `24000` | Gemini capacity controls.                                        |
| `GROQ_RPM`, `GROQ_RPD`, `GROQ_ASH`, `GROQ_ASD`         | `15`, `1800`, `6000`, `24000` | Groq capacity controls.                                          |
| `AI_CIRCUIT_*`                                         | see example                   | Circuit breaker thresholds and cooldown.                         |

Defaults stay below the free-tier limits of the hosted providers. Free-tier exhaustion does not create a paid fallback; retryable jobs wait and surface a truthful status.

`OPENROUTER_API_KEY` is optional. When set, Gemini remains the primary text provider and OpenRouter is tried only after retryable Gemini failures or an empty response. Permanent Gemini errors do not trigger a fallback. The fallback uses the free model/router and has no paid-provider path. Use a standard inference API key from OpenRouter, not a management/provisioning key; management keys are rejected for chat completion requests.

Do not print `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or any other provider key in logs.

## Web (`apps/web/.env`)

```dotenv
VITE_API_BASE_URL=http://localhost:3000/api
```

Vite embeds this value at build time. Set it to the deployed API base URL before building for production.

## Storage and database CLI files

`packages/storage/.env.example` documents the shared bucket values. The API and worker read their own S3 settings; changing only `packages/storage/.env` does not reconfigure running services.

`packages/db/.env.example` supplies `DATABASE_URL` and `SHADOW_DATABASE_URL` to Prisma CLI commands. Keep `DATABASE_URL` identical to the API and worker database URL for local work. The Prisma config resolves both variables; the shadow database only needs to exist for `migrate dev`.

## Production notes

- Use distinct, high-entropy JWT secrets per environment.
- Use a managed Postgres, Redis, S3-compatible store, and Qdrant service where possible.
- Leave `S3_ENDPOINT` unset only when using real AWS S3.
- Configure SMTP if verification and reset links must be delivered to real users.
- Set provider budgets and alerts outside the application; see [deployment.md](deployment.md).
