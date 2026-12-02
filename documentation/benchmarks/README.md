# Deterministic offline benchmark

`pnpm benchmark` measures local pipeline CPU overhead on synthetic meetings and
publishes machine-readable and Markdown tables in this directory.

It does not call Gemini, Groq, OpenRouter, Qdrant, Redis, Postgres, or any network service.
Provider calls are replaced with canned intelligence objects.

## Run

```powershell
pnpm benchmark
```

Useful options:

```powershell
pnpm benchmark --minutes 15,60 --iterations 20 --warmup 3
pnpm benchmark --pricing scripts/benchmark/pricing.json
pnpm benchmark --out documentation/benchmarks
pnpm benchmark --help
```

The command writes:

- [latest.json](latest.json) — full benchmark report.
- [latest.md](latest.md) — human-readable summary, token/cost table, stage detail,
  and limitations.

Both outputs intentionally omit host hardware, OS, runtime, and commit metadata.
Keep those details out of committed reports.

## What is measured

| Stage | Work |
| --- | --- |
| `intelligence.segment` | Split a transcript into extraction segments. |
| `intelligence.parse` | Parse and schema-validate canned per-segment intelligence. |
| `intelligence.verify.segment` | Match per-segment evidence quotes to transcript anchors. |
| `intelligence.merge` | Merge per-segment intelligence into one result. |
| `intelligence.verify.merged` | Match merged evidence quotes to transcript anchors. |
| `rag.chunk` | Build transcript chunks. |
| `rag.documents` | Build RAG documents from merged intelligence. |

Each fixture runs `--warmup` times without recording, then `--iterations` times
with recording. Timings use `performance.now()` on the current machine.

## Metric definitions

- **p50 / p95** — nearest-rank percentiles over recorded iterations.
- **Extraction RTF** — extraction CPU milliseconds divided by synthetic audio
  seconds. Lower is better. This is pipeline CPU cost, not real transcription
  real-time factor.
- **Pipeline RTF** — total measured CPU milliseconds divided by synthetic audio
  seconds.
- **Tokens** — estimated at four characters per token, not provider-reported
  usage.
- **Cost per meeting-hour** — token/audio usage multiplied by the dated pricing
  table, divided by fixture meeting hours.
- **Bottleneck** — stage with the largest p50 share of pipeline p50.

## Cost model

[pricing.json](../../scripts/benchmark/pricing.json) records only free-tier
rates. Free-tier cost is zero by definition and does not represent quotas or
paid usage. Paid rates are deliberately `null` so the report says
`unavailable` instead of inventing prices.

To publish paid cost, add a dated, sourced paid table to `pricing.json`, then
regenerate the report. Do not add a paid rate without a source.

## Interpretation limits

- Synthetic transcripts are generated at 150 words per minute; they are not
  real audio.
- Model latency, provider rate limits, retries, transcription accuracy, and
  embedding/indexing cost are not measured.
- Timings are machine-dependent. This is a committed snapshot, not a CI
  latency gate.
- The benchmark does not replace the A4 offline evaluation baseline or a
  provider-backed quality evaluation.

## Update procedure

1. Run `pnpm benchmark`.
2. Review the diff in `latest.json` and `latest.md`.
3. Keep the limitations intact and do not add host metadata.
4. Commit both generated files with any benchmark-code change.
