# Advanced meeting intelligence

This document records the first advanced capability set delivered after the
backend and delivery work. Deployment remains a separate decision.

## Implemented meeting types

Each type has a dedicated prompt and Zod schema. All schemas extend the common
intelligence shape so key topics, participants, important moments, open
questions, outcomes, and action items stay consistent across every meeting.

| Meeting type | Prompt version | Type-specific fields |
| --- | --- | --- |
| Lecture | `lecture/v1` | `learningObjectives`, `concepts` |
| Standup | `standup/v1` | `completedWork`, `currentWork`, `blockers` |
| Review | `review/v1` | `reviewedItems`, `findings` |
| Sales | `sales/v1` | `customerNeeds`, `objections`, `nextSteps` |
| Interview | `interview/v1` | `candidateSignals`, `roleRequirements`, `questionsAsked` |
| Brainstorm | `brainstorm/v1` | `ideas`, `evaluations`, `selectedIdeas` |
| Business | `business/v1` | `decisions`, `discussionPoints`, `risks` |

Generic fallback is retained. A classification of `OTHER` or a specialized
classification below `0.6` confidence routes to `generic/v1`. This is covered by
automated fixtures for every specialized type.

## Result and chat surfacing

Type-specific findings are normalized in the results view and rendered in
meeting-specific sections. Evidence quotes are preserved. The RAG document
builder indexes type-specific strings and findings as `meeting_detail` sources,
so chat citations can point back to the intelligence card.

## Speaker diarization and timestamps

Gemini transcripts are parsed into timestamped speaker turns and stored as
`transcript_segments` rows with millisecond offsets. Distinct provider speaker
labels become idempotent `Participant` rows keyed by `(meetingId, speakerId)`.
Labels are provider-supplied; no separate diarization model or paid fallback is
used. Audio chunks are transcribed in order with a running speaker index so a
chunk cannot restart at `Speaker 1` and merge unrelated speakers. The speech
prompt version is `speech-transcribe-v2`; older cached transcripts are not reused
because their cache version no longer matches. Existing meetings whose stored
transcript was produced by `speech-transcribe-v1` must be **re-transcribed**, not
merely rebuilt from the stored transcript, to populate segments and anchors.
Resume-from-intelligence intentionally keeps the stored text and cannot invent
timestamps.

Evidence quotes are matched against the verbatim transcript. A verified match
also carries `segmentId`, `segmentOrdinal`, `startMs`, `endMs`, and
`speakerLabel`. These anchors flow into RAG metadata and chat citations, and
the transcript UI renders each segment with a matching `#transcript-<id>`
anchor. Unmatched quotes are marked unverified and never receive an anchor.

### Database checks

After applying the migration to a database, confirm the two-speaker fixture:

```sql
SELECT "meetingId", COUNT(*) AS segments,
       MIN("startMs") AS first_ms, MAX("endMs") AS last_ms
FROM transcript_segments
GROUP BY "meetingId";

SELECT p."meetingId", p."speakerId", p."name", COUNT(s.id) AS turns
FROM participants p
LEFT JOIN transcript_segments s ON s."participantId" = p.id
GROUP BY p."meetingId", p."speakerId", p."name"
ORDER BY p."meetingId", p."speakerId";

SELECT s."ordinal", s."startMs", s."endMs", p."speakerId", s."text"
FROM transcript_segments s
JOIN transcripts t ON t.id = s."transcriptId"
LEFT JOIN participants p ON p.id = s."participantId"
WHERE t."meetingId" = '<meeting-id>'
ORDER BY s."ordinal";
```

Citations with anchors can be checked from intelligence document metadata:

```sql
SELECT metadata->>'segmentId' AS segment_id,
       metadata->>'startMs' AS start_ms,
       metadata->>'speakerLabel' AS speaker
FROM rag_documents
WHERE metadata ? 'segmentId'
LIMIT 10;
```

Adjust the table name if the deployed RAG collection uses a different physical
store.

## Cross-meeting search

`POST /api/search` is authenticated and uses the same per-user 120/min limit as
meeting routes. The request body accepts `query` and an optional `meetingIds`
array. The server derives the allowed meeting list from meetings owned by the
authenticated user with `COMPLETED` status; a supplied `meetingIds` list is only
intersected with that list. Foreign IDs are audited and never searched.

Search is hybrid: dense vector candidates and full-text lexical candidates are
fetched separately, deduplicated by document ID, then fused with reciprocal
rank fusion. Dense scores are filtered by `RAG_SCORE_THRESHOLD` before fusion;
lexical candidates must have token overlap. A per-meeting cap prevents one
meeting from filling the result list. No model-based reranker or paid provider
is used. The API returns `rankScore` for the fusion result and keeps
`denseScore`/`lexicalScore` available for interpretation. Large owner scopes are
batched so Qdrant filters stay bounded, and lexical failure degrades to
dense-only search.

Qdrant payload indexes for `meetingId` and `content` are created idempotently by
the worker indexing path when it prepares the collection. Searches do not mutate
Qdrant. Existing collections are upgraded on the next indexing run; index
readiness is cached per process to avoid repeated metadata calls.

Manual check — the probe authenticates first, then calls `/api/search`. Secrets
are read from the environment and are never printed:

```bash
SEARCH_EMAIL='owner@example.com' \
SEARCH_PASSWORD='<password>' \
OWNED_MEETING_ID='<owned-id>' \
FOREIGN_MEETING_ID='<foreign-id>' \
node scripts/manual/search/probe-search.mjs
```

The probe fails if any result belongs to `FOREIGN_MEETING_ID`. It has not been
executed here because it needs a real logged-in account. No unauthenticated API
probe was made.

## Free text-provider fallback

Gemini remains the primary text provider for summaries, classification, extraction,
merging, and chat answers. When `OPENROUTER_API_KEY` is configured, the worker and
RAG chat path add OpenRouter as a fallback behind the same `TextGenerationProvider`
interface.

- The default fallback model is `openrouter/free`; `OPENROUTER_MODEL` can pin a
  specific free model.
- Fallback happens only for retryable failures: quota, rate limit, transient
  network/provider errors, and empty responses.
- Permanent failures such as invalid credentials short-circuit the chain.
- If the key is unset, the fallback is disabled and Gemini behavior is unchanged.
- The worker applies the existing provider gate/circuit breaker to OpenRouter and
  has no paid-provider path.
- Embeddings remain Gemini-only. This is text-generation redundancy, not full
  provider redundancy.

`pnpm parity` is an opt-in live comparison of Gemini and OpenRouter on the A4
fixtures. It writes `documentation/eval/provider-parity.{json,md}` only when both
keys are present. It is not part of the deterministic `pnpm eval` gate.

## Deterministic performance benchmark

`pnpm benchmark` runs the extraction and RAG-document CPU stages on synthetic
15, 30, 60, and 120-minute transcripts with canned provider outputs. It writes
`documentation/benchmarks/latest.json` and `latest.md` with p50/p95 timings,
extraction RTF, estimated tokens, bottleneck stage, and free-tier cost per
meeting-hour.

This is not a provider-backed benchmark: it does not measure Gemini/Groq/OpenRouter
latency, real transcription RTF, quota behavior, embedding/indexing cost, or
paid-provider pricing. Paid rates remain `unavailable` until a dated, sourced
table is configured in `scripts/benchmark/pricing.json`. See
`documentation/benchmarks/README.md` for definitions and update steps.

## Verification

Automated fixture coverage lives in `tests/intelligence-pipelines.test.ts`,
`tests/rag-document-builder.test.ts`, `tests/speech-transcript-parser.test.ts`,
`tests/transcription-segments.test.ts`, `tests/transcript-repository.test.ts`, `tests/intelligence-unit.test.ts`,
`tests/rag-unit.test.ts`, `tests/search-service.test.ts`,
`tests/chat-citation-anchor.test.ts`, `tests/text-router.test.ts`, and
`tests/openrouter-provider.test.ts`. Manual routing probes live in
`scripts/manual/intelligence/`; the authenticated cross-meeting search probe is
`scripts/manual/search/probe-search.mjs` and is documented above.

Verification performed locally:

- `pnpm.cmd check-types`
- `pnpm.cmd lint` — 0 errors, 2 pre-existing warnings
- `pnpm.cmd test`
- `pnpm.cmd build`
- `pnpm.cmd benchmark` — deterministic offline CPU/token benchmark

No production deployment, provider-backed live audio drill, or migrated-database
drill was performed for this capability set. The SQL above is the check to run
once a database with the new migration is available.
