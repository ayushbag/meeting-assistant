# Migrations, backups, and restore

## Migration rules

1. Make additive and nullable changes first.
2. Add indexes concurrently where the database supports it.
3. Put destructive changes — dropping columns, narrowing types, adding `NOT NULL` without a default — in a later release.
4. Deploy code that tolerates both the old and new schema before applying the destructive change.
5. Never down-migrate automatically.
6. Roll the application back before reversing a database change.
7. If a reversal is unavoidable, review it manually and record the reason in [deployment-log.md](deployment-log.md).
8. Run the drift check before every release:

```bash
pnpm --filter @repo/db migrate:diff
```

Apply migrations on the target with:

```bash
pnpm --filter @repo/db migrate:deploy
```

`deploy/release.sh` applies forward migrations before switching the release symlink. It does not reverse migrations on failure.

## What must be backed up

| System    | Why                                                                            | Method                                             |
| --------- | ------------------------------------------------------------------------------ | -------------------------------------------------- |
| Postgres  | Users, meetings, recordings, transcripts, summaries, intelligence, diagnostics | Daily logical dump or managed snapshot             |
| S3/MinIO  | Original uploads and extracted audio                                           | Bucket versioning plus replicated/snapshot storage |
| Qdrant    | Meeting embeddings used by chat                                                | Scheduled collection snapshots                     |
| Env files | Runtime configuration and secrets                                              | Secret manager or encrypted backup, never Git      |

## Postgres backup

For the local Compose service:

```bash
mkdir -p backups
docker exec meetinglens-postgres \
  pg_dump -U postgres -Fc meetinglens > "backups/meetinglens-$(date +%Y%m%d).dump"
```

For managed Postgres, use the provider's snapshot or `pg_dump` against a read replica.

Keep at least seven daily and four weekly backups, or follow your retention policy. Test restores regularly; an untested backup is not a backup.

## Object storage backup

Enable versioning on the production bucket.

AWS S3:

```bash
aws s3api put-bucket-versioning \
  --bucket meetinglens \
  --versioning-configuration Status=Enabled
```

MinIO:

```bash
mc version enable local/meetinglens
```

Also enable replication or a separate snapshot strategy. Bucket versioning alone does not protect against deletion of the whole account or region.

A lifecycle rule may expire orphaned `recordings/` objects. Scope invalid-media expiry with the `meetinglens-status=invalid` object tag written by the API and worker; a broad rule over `recordings/` must not be applied without confirming retention requirements.

Example AWS S3 lifecycle configuration for tagged invalid media only:

```json
{
  "Rules": [
    {
      "ID": "expire-tagged-invalid-media",
      "Status": "Enabled",
      "Filter": {
        "And": {
          "Prefix": "recordings/",
          "Tag": { "Key": "meetinglens-status", "Value": "invalid" }
        }
      },
      "Expiration": { "Days": 7 },
      "AbortIncompleteMultipartUpload": { "DaysAfterInitiation": 1 }
    }
  ]
}
```

Apply it with `aws s3api put-bucket-lifecycle-configuration`; use the equivalent tag-scoped lifecycle API in other S3-compatible stores. For MinIO:

```bash
mc ilm rule add \
  --prefix "recordings/" \
  --tags "meetinglens-status=invalid" \
  --expire-days 7 \
  <alias>/<bucket>
```

Verify the rule with `mc ilm rule list <alias>/<bucket>`. A tag-scoped rule was applied and listed successfully against the local MinIO `meetings` bucket on 2026-11-30; applying it to a production bucket remains an operator task.

## Invalid-media object cleanup

Invalid uploads are never deleted synchronously. They remain available for incident review and are tagged for scoped lifecycle expiry. To review them before expiry:

```bash
docker exec meetinglens-postgres psql -U postgres -d meetinglens -c "
SELECT r.\"fileKey\", r.\"failureCode\", r.\"error\", m.\"id\" AS \"meetingId\"
FROM recordings r
JOIN meetings m ON m.\"id\" = r.\"meetingId\"
WHERE r.\"status\" = 'FAILED' AND r.\"failureCode\" = 'INVALID_MEDIA'
ORDER BY r.\"uploadedAt\" DESC;
"
```

Delete an object only after the row above is confirmed and its meeting is no longer needed for incident review:

```bash
aws s3api delete-object --bucket meetinglens --key "<reviewed fileKey>"
```

For MinIO, use `mc rm` against the same reviewed key:

```bash
mc rm <alias>/<bucket>/<reviewed fileKey>
```

Never bulk-delete every tagged object without a saved list of reviewed keys.

## Qdrant backup

Create a collection snapshot through the Qdrant snapshot API. For local Compose:

```bash
curl -fsS -X POST \
  "http://localhost:6333/collections/meetinglens/snapshots?wait=true"
```

Download the snapshot to durable storage and verify its size. Use the restore API for your installed Qdrant version when recovering; snapshot endpoints vary between releases, so confirm against the deployed server version rather than assuming a path.

## Scratch restore drill

Perform this drill before a release and after any backup configuration change. Do not restore over production.

### 1. Restore Postgres to a scratch database

```bash
createdb meetinglens_scratch
pg_restore --clean --if-exists \
  -d "postgresql://postgres:postgres@localhost:5432/meetinglens_scratch" \
  backups/meetinglens-YYYYMMDD.dump

DATABASE_URL="postgresql://postgres:postgres@localhost:5432/meetinglens_scratch" \
  pnpm --filter @repo/db migrate:deploy

DATABASE_URL="postgresql://postgres:postgres@localhost:5432/meetinglens_scratch" \
  pnpm --filter @repo/db migrate:diff
```

Compare row counts for `User`, `Meeting`, `Recording`, `Transcript`, `Summary`, `MeetingIntelligence`, and `ChatMessage` against the source.

### 2. Restore objects to a scratch bucket

Restore the backup into a separate bucket such as `meetinglens-scratch`. Point a scratch API/worker env pair at that bucket and verify:

- Completed meeting recordings are downloadable.
- Extracted audio objects referenced by transcripts exist.
- No scratch process writes to the production bucket.

### 3. Restore Qdrant to a scratch collection

Create a new collection name, restore the snapshot into it, and point a scratch API/worker env pair at that collection. Ask a known chat question and confirm the same source citations are returned.

### 4. Record the result

Write the date, backup used, scratch targets, checks performed, and any differences into [deployment-log.md](deployment-log.md).

## Current verification status

Backup commands and restore guidance are documented here. A production backup restore to a scratch target has not yet been recorded; the first real drill must be added to the deployment log.
