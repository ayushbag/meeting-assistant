# Deployment

MeetingLens is target-neutral. The repository contains local Docker Compose definitions for dependencies, but it does not assume VPS, AWS, or any managed platform for the application itself.

## What is and is not provided

Provided:

- `docker-compose.yml` for local Postgres, Redis, MinIO, and Qdrant.
- Per-service env examples.
- A source-build release script at `deploy/release.sh`.
- A symlink-based release layout, health gate, and automatic rollback in that script.
- Migration, backup, and restore guidance in [migrations-and-backups.md](migrations-and-backups.md).

Not provided:

- Application Dockerfiles. The API and worker are built from source with `pnpm build`.
- A platform-specific deploy manifest.
- Managed dashboards or automated budget enforcement. Budget alarms must be configured with the provider or cloud account.
- A managed backup scheduler. Backups must be scheduled by the operator.

## Topology

A minimal production topology needs:

| Component             | Requirement                                                   |
| --------------------- | ------------------------------------------------------------- |
| Postgres              | Persistent database, migration access from the release host   |
| Redis                 | Queues, rate limits, provider capacity buckets                |
| S3-compatible storage | Bucket for uploaded objects and extracted audio               |
| Qdrant                | Collection for meeting embeddings                             |
| Gemini API key        | Primary provider for AI jobs                                  |
| Groq API key          | Optional free transcription fallback                          |
| OpenRouter API key    | Optional free text-generation fallback                        |
| Worker host           | `ffmpeg`/`ffprobe` installed and outbound access to providers |
| API host              | `ffmpeg`/`ffprobe` installed for pre-queue validation; SMTP if real emails are needed |

The web app is a static Vite build. Serve `apps/web/dist` with any reverse proxy or static host and point `VITE_API_BASE_URL` at the deployed API.

Health endpoints are outside `/api`:

- `GET /health/live` → `{"status":"live"}`
- `GET /health/ready` → `200` with `{"status":"ready",...}` or `503` when a dependency is unavailable

## Production build

On the release host:

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm generate
pnpm --filter @repo/db migrate:diff
pnpm --filter @repo/db migrate:deploy
pnpm build
```

Set `VITE_API_BASE_URL` before `pnpm build` so the web bundle points at the correct API.

The compiled entry points are:

- API: `apps/api/dist/src/index.js`
- Worker: `apps/worker/dist/src/index.js`

Each process must run with its own package directory as the working directory so `dotenv/config` loads the correct `.env` file:

```bash
cd apps/api && node dist/src/index.js
cd apps/worker && node dist/src/index.js
```

`deploy/release.sh` starts these through stable symlink paths so a process reload picks up the new release.

## Shared env layout

The release script expects a shared env directory laid out like this:

```text
/srv/meetinglens/shared-env/
  deploy.env
  apps/api/.env
  apps/worker/.env
  apps/web/.env
  packages/db/.env
  packages/storage/.env
```

It symlinks the service `.env` files into each new release. Secrets stay outside the release directories.

## Release procedure

Export these variables or place them in `$SHARED_ENV_DIR/deploy.env`:

```bash
REPO_DIR=/srv/meetinglens/repo
RELEASES_DIR=/srv/meetinglens/releases
CURRENT_LINK=/srv/meetinglens/current
SHARED_ENV_DIR=/srv/meetinglens/shared-env
API_ORIGIN=http://127.0.0.1:3000
```

Then run:

```bash
bash deploy/release.sh v1.0.0
```

The script:

1. Validates required variables and tools (`git`, `pnpm`, `pm2`, `curl`, `tar`).
2. Creates a new timestamped release from the tag.
3. Symlinks shared env files into the release.
4. Installs dependencies with `--frozen-lockfile`.
5. Generates the Prisma client and applies forward migrations.
6. Builds all packages.
7. Switches `CURRENT_LINK` to the new release.
8. Starts or reloads the PM2 API and worker processes from the stable symlink.
9. Polls `/health/ready` for the configured number of attempts.
10. Automatically restores the previous symlink and reloads the previous code if the health gate fails.

The script never runs a database down-migration. See [migrations-and-backups.md](migrations-and-backups.md).

If the API is behind a reverse proxy, set `API_ORIGIN` to the internal API origin that can reach `/health/ready` without going through a browser login.

## Manual rollback

If the script cannot run:

```bash
ls -l /srv/meetinglens/current
ln -sfn /srv/meetinglens/releases/<previous-release> /srv/meetinglens/current-tmp
mv -T /srv/meetinglens/current-tmp /srv/meetinglens/current
pm2 reload meetinglens-api --update-env
pm2 reload meetinglens-worker --update-env
curl -fsS http://127.0.0.1:3000/health/ready
```

Do not reverse a migration as part of an app rollback unless the old code is known to be compatible with the reverted schema.

## Cost and budget alarms

Configure alarms outside the application:

- Gemini daily token/request budgets and alerts in the provider console.
- Groq daily request/audio budgets and alerts in the provider console.
- OpenRouter free-model request budgets and alerts in the provider console.
- Redis memory alerts for queue growth and rate-limit keys.
- Postgres storage and connection alerts.
- S3 storage/request alerts and bucket versioning.
- Qdrant disk alerts and snapshot schedule.
- A spike in the `media.invalid` metric: alert only after confirming it is not an expected burst of user-uploaded bad files.

The worker already has bounded provider capacity buckets, jittered retry backoff, and a circuit breaker. These protect the free-tier budget but do not replace provider-side alarms.

## Observability

- Every API response includes `x-request-id`.
- Errors return a JSON envelope with `message`, `errorCode`, and `requestId`.
- Structured logs are emitted by API and worker processes.
- Worker logs report active queues and graceful shutdown progress.
- Invalid media emits `event=media.invalid` with `audit=true` and increments the `media.invalid` metric; a terminal failure resolves its job normally.
- API shutdown waits for active HTTP requests, then closes queues, Redis, and Prisma with a 30-second cap.
- Worker shutdown stops taking new jobs and waits for active jobs with a 120-second cap.

A real `SIGTERM` during an active job has been verified synthetically on Windows but not yet against a Linux/Docker target. Record the first real drill in [deployment-log.md](deployment-log.md).

## Release checklist

- [ ] Clean-clone install and all four gates pass.
- [ ] `pnpm --filter @repo/db migrate:diff` passes.
- [ ] Provider budgets and alarms are active.
- [ ] Backups are current and a scratch restore has been exercised.
- [ ] Env files are present in `SHARED_ENV_DIR`.
- [ ] `VITE_API_BASE_URL` matches the deployed API.
- [ ] `deploy/release.sh` completes its health gate, or manual rollback is performed.
- [ ] Deployment log updated with the release, health result, and any rollback.
