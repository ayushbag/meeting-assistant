# Runbook

Use this guide to diagnose and recover a running MeetingLens deployment.

## Quick health triage

```bash
curl -fsS http://127.0.0.1:3000/health/live
curl -fsS http://127.0.0.1:3000/health/ready
```

| Result                                   | Meaning                        | Action                                            |
| ---------------------------------------- | ------------------------------ | ------------------------------------------------- |
| `/health/live` 200                       | API process is running         | If ready fails, check dependencies below.         |
| `/health/ready` 200 with `status: ready` | Dependencies are reachable     | Continue.                                         |
| `/health/ready` 503                      | A dependency is unavailable    | Inspect Postgres, Redis, S3, and Qdrant.          |
| Connection refused                       | API process down or wrong port | Check PM2/systemd logs and the configured `PORT`. |

Readiness lives at `/health/ready`, not `/api/health/ready`.

Every API response includes `x-request-id`. Quote that ID in bug reports and log searches. Errors use a JSON envelope with `message`, `errorCode`, and `requestId`; internal error messages are not echoed to clients.

## Dependency checks

### Postgres

```bash
docker exec meetinglens-postgres pg_isready -U postgres -d meetinglens
pnpm --filter @repo/db migrate:diff
```

Migration drift must be fixed before a release. Do not hand-edit schema state to hide drift.

### Redis

```bash
docker exec meetinglens-redis redis-cli ping
```

Redis backs BullMQ queues, auth/meeting rate limits, and provider capacity buckets. Flushing Redis drops queued jobs and rate-limit state; treat it as a last resort.

### S3 / MinIO

```bash
curl -fsS http://localhost:9000/minio/health/live
```

Confirm the bucket exists and API/worker credentials can list, put, and get objects. Check `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`, and bucket name in both services.

### Qdrant

```bash
curl -fsS http://localhost:6333/healthz
curl -fsS http://localhost:6333/collections/meetinglens
```

A missing collection affects chat retrieval. Restore from a snapshot per [migrations-and-backups.md](migrations-and-backups.md); avoid deleting vectors from production to "fix" a bad answer.

## Upload or job stuck

1. Confirm the browser upload finished and the API returned a meeting ID.
2. Check the meeting status in the web UI or authenticated API.
3. Check that the worker is alive and logs show it listening on:
    - `media-extraction`
    - `ai-processing`
    - `meeting-maintenance`
4. Inspect queue depth:

```bash
redis-cli LLEN bull:media-extraction:wait
redis-cli LLEN bull:ai-processing:wait
redis-cli LLEN bull:ai-processing:active
```

5. Inspect failed jobs:

```bash
redis-cli ZCARD bull:media-extraction:failed
redis-cli ZCARD bull:ai-processing:failed
redis-cli ZRANGE bull:ai-processing:failed 0 9 WITHSCORES
```

6. Confirm `ffmpeg`/`ffprobe` are on the worker's `PATH` and the object is downloadable from S3.

Transcription failures short-circuit the pipeline. If there is no usable transcript, there should be no summary, intelligence, embeddings, or chat indexing for that meeting.

## Provider quota or circuit open

Symptoms:

- Meeting status stays retryable or waiting.
- Logs mention quota exhaustion, rate limiting, or circuit state.
- Jobs do not progress even though queues are reachable.

Actions:

1. Check Gemini, Groq, and OpenRouter quota in their provider consoles.
2. Check `AI_REDIS_KEY_PREFIX` capacity buckets in Redis.
3. Do not add a paid fallback; the design intentionally uses free providers only.
4. Lower concurrent workers or tighten `GEMINI_*` / `GROQ_*` / `OPENROUTER_*` limits if the quota is repeatedly exhausted.
5. Wait for the quota window or increase limits only within the free tier.
6. Retry from the web UI once capacity returns.

Never log or print `GROQ_API_KEY`, `OPENROUTER_API_KEY`, or other provider keys.

## Rate-limit 429

Two independent Redis-backed limits exist:

| Limit          | Default     | Key                   | Typical cause                                |
| -------------- | ----------- | --------------------- | -------------------------------------------- |
| Auth           | 20 / 15 min | IP + normalized email | Repeated login/reset attempts                |
| Meeting routes | 120 / min   | Authenticated user    | Too many uploads, part URLs, or status polls |

Inspect response headers:

```bash
curl -i -b cookies.txt http://localhost:3000/api/meetings?limit=1
```

Look for `RateLimit` and `RateLimit-Policy`. A `429` body contains `errorCode: RATE_LIMIT_EXCEEDED` and a request ID. Wait for the window or raise the relevant env limit deliberately; do not disable rate limiting.

## Email verification or reset link not delivered

- Without `SMTP_HOST`, links are written to the API log in development. Search for the request ID or user email.
- With SMTP configured, verify `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM`.
- Tokens are purpose-bound and single-use. A reused token returns an error.
- Check `EMAIL_VERIFICATION_TTL_MINUTES` and `PASSWORD_RESET_TTL_MINUTES` before assuming a token is broken.

## Chat returns no answer

Expected states are `Not in this meeting` and `No answer is available right now.`

Check:

1. Meeting is `COMPLETED`.
2. A valid transcript exists.
3. Embeddings were indexed into the configured Qdrant collection.
4. `RAG_SCORE_THRESHOLD` is not so high that valid sources are excluded.
5. Citations resolve to transcript sources.

Raw HTML is disabled. Links allow only `http`, `https`, and `mailto`.

## Invalid media

Invalid media is terminal. Multipart completion downloads the object, runs `ffprobe` metadata checks and a bounded `ffmpeg` decode probe, and rejects invalid bytes before enqueueing. The worker repeats the check before extraction. A successful rejection sets meeting and recording status to `FAILED`, sets `failureCode=INVALID_MEDIA`, tags the object with `meetinglens-status=invalid`, emits `event=media.invalid` with `audit=true`, and increments `media.invalid`. The job resolves without a rethrow, so it cannot block later work.

The retry endpoint returns HTTP 422 with `errorCode=MEDIA_REUPLOAD_REQUIRED`. Retry is not offered in the UI when `failureCode=INVALID_MEDIA`. The user must choose a new recording and upload a new file. Do not resume the same upload, retry the same object, or tell the user to retry again later.

Inspect invalid recordings:

```bash
docker exec meetinglens-postgres psql -U postgres -d meetinglens -c "
SELECT r.\"fileKey\", r.\"failureCode\", r.\"error\", m.\"id\" AS \"meetingId\"
FROM recordings r
JOIN meetings m ON m.\"id\" = r.\"meetingId\"
WHERE r.\"status\" = 'FAILED' AND r.\"failureCode\" = 'INVALID_MEDIA'
ORDER BY r.\"uploadedAt\" DESC;
"
```

Check logs and metric deltas by searching for `media.invalid` and `metric=media.invalid`. Confirm both API and worker hosts have `ffmpeg` and `ffprobe` on `PATH` if a healthy file is rejected with `MEDIA_VALIDATION_UNAVAILABLE`; that condition is operational, not terminal.

Objects tagged `meetinglens-status=invalid` expire under the scoped lifecycle rule described in [migrations-and-backups.md](migrations-and-backups.md). Remove an object manually only after reviewing its database row and preserving the reviewed key list; never bulk-delete tagged objects without that review.

## Failed-job cleanup

Destructive Redis commands require confirmation and a backup of the job IDs.

```bash
redis-cli ZRANGE bull:ai-processing:failed 0 -1 WITHSCORES
redis-cli ZREM bull:ai-processing:failed <job-id>
```

Only remove jobs whose database state has been reviewed. Deleting a failed job does not retry it and does not restore a meeting. Terminal invalid-media jobs resolve normally and should not appear in the failed set; old retained entries require the same database review before removal.

## Deploy failure or rollback

`deploy/release.sh` switches a symlink, reloads PM2, and polls `/health/ready`. On failure it restores the previous symlink and reloads the previous code automatically.

Manual rollback procedure and health gate details are in [deployment.md](deployment.md).

After any rollback:

1. Confirm `/health/ready` returns 200.
2. Confirm worker logs show it listening on all three queues.
3. Check the first completed meeting after rollback for chat citations.
4. Record the event in [deployment-log.md](deployment-log.md).

Database down-migration is not automatic. Roll back code first.

## Graceful shutdown

API shutdown stops accepting HTTP work, closes queues, Redis, and Prisma, and exits within 30 seconds. Worker shutdown stops taking new jobs, waits for active jobs, stops metrics reporters, closes queues, Redis, and Prisma, and exits within 120 seconds.

Synthetic `SIGTERM` handling has been verified on Windows. A real `SIGTERM` during an active job on Linux/Docker remains the first deployment drill to record.

## Log locations

When running locally with restored background services:

- API: `C:\Users\HP\AppData\Local\Temp\meetinglens-p78-api.log`
- Worker: `C:\Users\HP\AppData\Local\Temp\meetinglens-p78-worker.log`
- Web: `C:\Users\HP\AppData\Local\Temp\meetinglens-p75-web-restored.log`

These paths are local evidence, not production locations. Configure your host's log shipping for real deployments.
