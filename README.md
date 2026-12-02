# MeetingLens

MeetingLens is a web application that turns a meeting recording into a searchable transcript, structured summary, decision and action-item notes, and a chat interface grounded in that meeting.

The current build supports business and generic meetings through the browser. Recordings are uploaded as audio or video, processed asynchronously, and made available with citations that link answers back to transcript sources.

## Current scope

- Web application only.
- Business and generic meeting result views.
- Email/password authentication with httpOnly cookies.
- Free hosted AI providers only: Gemini is primary; OpenRouter is an optional text fallback and Groq Whisper is an optional transcription fallback.
- No Chrome extension, teams/workspaces, billing, calendar/Zoom/Meet integrations, mobile apps, or analytics dashboards.
- No local Whisper service, no GPU requirement, and no paid-provider fallback.

## Features

- Multipart upload of audio and video files, with a 500 MiB completed-object cap by default.
- MP4 uploads are accepted when the file contains an audio stream.
- Pre-queue media validation with `ffprobe` metadata checks and a bounded `ffmpeg` decode probe.
- Invalid media fails terminally with `INVALID_MEDIA` diagnostics and requires a fresh upload.
- Background processing through BullMQ workers.
- Transcript, summary, and meeting-intelligence results.
- Chat over a completed meeting with `[Source 1, Source 3]` citation chips.
- Honest no-answer states: `Not in this meeting` and `No answer is available right now.`
- Retry and job-status visibility for recoverable failures.
- Email verification and password reset; when SMTP is not configured, development links are logged.
- Request IDs, health endpoints, structured logs, Redis-backed rate limits, audit logs, and graceful shutdown.
- Repository-based data access so API and worker services can be unit tested without Prisma.

Speaker labels are preserved when the transcription provider emits them. MeetingLens does not run a separate diarization model.

## Architecture

| Concern        | Implementation                                                                  |
| -------------- | ------------------------------------------------------------------------------- |
| Web            | React, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query             |
| UI             | Shared components in `packages/ui`                                              |
| API            | Node.js, Express, TypeScript, Zod validation, cookie auth                       |
| Database       | PostgreSQL via Prisma; queries live behind `@repo/db/repositories`              |
| Queue          | BullMQ on Redis                                                                 |
| Object storage | S3-compatible storage; MinIO for local development                              |
| Vector search  | Qdrant                                                                          |
| AI             | Gemini primary; OpenRouter text fallback; Groq Whisper transcription fallback   |
| Tests          | Vitest unit, gated integration, and HTTP e2e suites                             |
| CI             | GitHub Actions on every push and pull request                                   |

The API is mounted at `/api` by default. Health endpoints are at `/health/live` and `/health/ready`, outside the `/api` prefix.

## Runtime flow

1. The browser authenticates and uploads a file in parts.
2. Multipart completion verifies object metadata, probes the media, decodes a short sample, and then enqueues media extraction.
3. Invalid media is marked `FAILED` before enqueueing and cannot be retried into processing; a new upload is required.
4. The worker rechecks the media, extracts audio with `ffmpeg`, and enqueues AI processing.
5. Transcription failures short-circuit the pipeline. No summary, intelligence, embeddings, or chat indexing is produced without a usable transcript.
6. Results are persisted, embeddings are indexed in Qdrant, and the meeting becomes available for chat.
7. Provider quota exhaustion keeps the job retryable and surfaces a truthful waiting state.

## Prerequisites

- Node.js 18 or newer.
- pnpm 9.0.0.
- Docker Compose for local Postgres, Redis, MinIO, and Qdrant.
- `ffmpeg` and `ffprobe` on both the API and worker hosts.
- A Gemini API key for processing jobs.
- An optional OpenRouter API key for the free text-generation fallback.
- An optional Groq API key for transcription fallback.

## Quick start

```bash
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/worker/.env.example apps/worker/.env
cp apps/web/.env.example apps/web/.env
cp packages/db/.env.example packages/db/.env
cp packages/storage/.env.example packages/storage/.env

docker compose up -d
pnpm install --frozen-lockfile
pnpm generate
pnpm --filter @repo/db migrate:deploy
pnpm dev
```

Open:

- Web: http://localhost:5173
- API: http://localhost:3000/api
- Liveness: http://localhost:3000/health/live
- Readiness: http://localhost:3000/health/ready
- MinIO console: http://localhost:9001

Create the `meetinglens` bucket in MinIO if it does not already exist, and add real provider keys to `apps/api/.env` and `apps/worker/.env`.

On Windows, use `pnpm.cmd` in place of `pnpm`.

See [documentation/setup.md](documentation/setup.md) for details and [documentation/environment.md](documentation/environment.md) for every environment file.

## Verification

```bash
pnpm check-types
pnpm lint
pnpm test
pnpm build
```

Integration and HTTP e2e suites are gated behind `RUN_INTEGRATION_TESTS=1` and `RUN_E2E_TESTS=1`; see [documentation/setup.md](documentation/setup.md).

## Deployment and operations

Deployment is target-neutral: the repository does not assume VPS, AWS, or any other managed platform. See:

- [documentation/deployment.md](documentation/deployment.md)
- [documentation/migrations-and-backups.md](documentation/migrations-and-backups.md)
- [documentation/runbook.md](documentation/runbook.md)
- [documentation/deployment-log.md](documentation/deployment-log.md)
- [deploy/release.sh](deploy/release.sh)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).
