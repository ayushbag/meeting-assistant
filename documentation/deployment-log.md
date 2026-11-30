# Deployment log

Use this file to record every release and drill. Keep it truthful: if a step was not performed, mark it pending rather than implying success.

## Verification record

| Date       | Activity                          | Target                                            | Result | Evidence                                                                                                                                                                                                                                                   |
| ---------- | --------------------------------- | ------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-30 | Clean checkout install and gates  | Temporary Git worktree at `324ee0e`               | Passed | `pnpm install --frozen-lockfile`, `pnpm generate`, `pnpm check-types`, `pnpm lint`, `pnpm test`, `pnpm build`, `pnpm --filter @repo/db migrate:diff`. Tests: 42 passed, 5 skipped. Lint: 0 errors, 2 pre-existing warnings. Migration diff: no difference. |
| 2026-11-30 | Gates after documentation changes | Working tree                                      | Passed | Same four gates and migration diff; 42 passed, 5 skipped; 2 pre-existing lint warnings.                                                                                                                                                                    |
| 2026-11-30 | Gated integration + HTTP e2e      | Local API, worker, Postgres, Redis, MinIO, Qdrant | Passed | `RUN_INTEGRATION_TESTS=1`, `RUN_E2E_TESTS=1`, original 97 MB MP4 fixture; 47 passed, 0 failed.                                                                                                                                                             |
| 2026-11-30 | Readiness probe                   | `http://localhost:3000/health/ready`              | Passed | HTTP 200 with all dependencies ready.                                                                                                                                                                                                                      |
| 2026-11-30 | Meeting-route rate-limit header   | Authenticated local API request                   | Passed | `RateLimit-Policy: "expensive"; q=120; w=60`.                                                                                                                                                                                                              |
| 2026-11-30 | Release script syntax check       | `deploy/release.sh`                               | Passed | `bash -n deploy/release.sh`.                                                                                                                                                                                                                               |
| 2026-11-30 | Four gates after media validation | Working tree                                      | Passed | `pnpm check-types`, `pnpm lint`, `pnpm test`, `pnpm build`; 53 passed, 6 skipped; 0 errors, 2 pre-existing lint warnings; migration diff no difference.                                                                                                    |
| 2026-11-30 | Gated integration + HTTP e2e      | Local API, worker, Postgres, Redis, MinIO, Qdrant | Passed | `RUN_INTEGRATION_TESTS=1`, `RUN_E2E_TESTS=1`; 59 passed, 0 failed; valid WAV completed and random bytes returned `MEDIA_INVALID` then `MEDIA_REUPLOAD_REQUIRED` on retry.                                                                                   |
| 2026-11-30 | Invalid-media terminal handling   | Local API log and worker unit test                | Passed | API emitted `event=media.invalid` with `audit=true`; worker test confirmed `failureCode=INVALID_MEDIA`, `media.invalid` metric, tagging, and normal job resolution without retry.                                                                            |
| 2026-11-30 | Ready check with dependency down  | Local API and Redis container                     | Passed | Redis stopped: `/health/ready` returned 503 `not_ready` with redis down; Redis restored: 200 `ready`.                                                                                                                                                      |
| 2026-11-30 | Local invalid-media cleanup drill | Local API, MinIO `meetings`, Redis                | Passed | Fresh random-byte upload returned `errorCode=MEDIA_INVALID`, `meetingStatus=FAILED`, `failureCode=INVALID_MEDIA`, and retry `errorCode=MEDIA_REUPLOAD_REQUIRED`; `bull:media-extraction:failed` stayed 2→2; synthetic failed-set ZADD/ZREM restored 2→3→2; object tag verified; scoped lifecycle rule listed; reviewed object removed and stat confirmed missing. |
| 2026-11-30 | Gates after local drill records   | Working tree                                      | Passed | All four gates rerun; 53 passed, 6 skipped; 0 errors, 2 pre-existing lint warnings; build passed.                                                                                                                                                            |

The clean checkout was taken from committed code before this documentation was added. Documentation and env example changes do not affect the code gates; the gates were also rerun in the working tree after those changes.

## Deployment entries

No production deployment has been recorded yet.

When deploying, add a row with:

| Date       | Release tag | Target       | Symlink        | Health gate | Result             | Operator |
| ---------- | ----------- | ------------ | -------------- | ----------- | ------------------ | -------- |
| YYYY-MM-DD | `vX.Y.Z`    | host/cluster | previous → new | 200 / 503   | success / rollback | name     |

Record the exact health URL used and attach or reference logs without including secrets.

## Rollback drills

No automatic rollback has been exercised against a real deployment target.

The intended drill is:

1. Deploy a tagged release with a deliberately failing health gate or bad env value.
2. Confirm `deploy/release.sh` restores the previous symlink automatically.
3. Confirm PM2 reloads the previous API and worker code.
4. Confirm `/health/ready` returns 200.
5. Record the result below.

Status: pending. No automatic rollback has been exercised against a real deployment target. When it is performed, record the date, release, trigger, restored release, health result, and operator in this section.

## Backup restore drills

No production backup has been restored to a scratch target yet.

Follow [migrations-and-backups.md](migrations-and-backups.md) and record:

Status: pending. No production backup has been restored to a scratch target. When it is performed, record the date, backup identity, scratch database, scratch bucket, scratch collection, and result in this section.

## Graceful shutdown drill

Synthetic `SIGTERM` handling was verified on Windows during the hardening work. A real `SIGTERM` during an active job has not been sent on Linux/Docker.

Required drill:

1. Start a real upload and confirm a worker job is active.
2. Send `SIGTERM` to the worker.
3. Confirm logs show active jobs finishing and `Worker shutdown complete` without a forced exit.
4. Confirm the meeting reaches a valid status after restart.
5. Repeat for the API and confirm `API shutdown complete`.

Status: pending. A real `SIGTERM` during an active job has not been sent on Linux/Docker. When it is performed, record the date, target, active job ID, shutdown logs, and final meeting status in this section.
