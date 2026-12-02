# MeetingLens documentation

These files are the committed setup and operator documentation. Local implementation notes under `docs/` are ignored by Git and are not part of this set.

| Document                                               | Use it for                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| [setup.md](setup.md)                                   | Clone, configure, start, and verify the local stack                                      |
| [environment.md](environment.md)                       | Every env file and the important defaults                                                |
| [deployment.md](deployment.md)                         | Target-neutral production topology, release script, health gate, rollback, budget alarms |
| [migrations-and-backups.md](migrations-and-backups.md) | Migration rules, backup methods, and scratch restore drill                               |
| [runbook.md](runbook.md)                               | Diagnose health, uploads, queues, quotas, rate limits, email, chat, and failed jobs      |
| [deployment-log.md](deployment-log.md)                 | Verified deployments, drills, and pending operational work                               |
| [eval/README.md](eval/README.md)                       | Offline evaluation harness, metrics, live-provider parity, and baseline update procedure |
| [benchmarks/README.md](benchmarks/README.md)           | Deterministic offline performance/token benchmark and committed tables                   |

Start with [setup.md](setup.md) for development or [deployment.md](deployment.md) for a release.

## Current truth

- The product is a web application for business and generic meetings.
- The API, worker, and web app run from source; there are no application Dockerfiles.
- Docker Compose starts local dependencies only.
- Gemini is the primary AI provider; OpenRouter is an optional free text fallback, and Groq Whisper is an optional free transcription fallback.
- There is no local Whisper service, GPU requirement, paid fallback, Chrome extension, teams/workspaces, billing, analytics dashboard, calendar/Zoom/Meet integration, or mobile app.
- A committed offline evaluation baseline gates pipeline behavior; live-provider evaluation is not part of that gate. `pnpm parity` is the opt-in Gemini/OpenRouter comparison.
- A deterministic offline benchmark publishes pipeline CPU/token tables; it does not measure provider latency or paid cost.
- A production deployment, automatic rollback drill, scratch backup restore, and real Linux/Docker `SIGTERM` drill have not yet been recorded in [deployment-log.md](deployment-log.md).

Keep this file and the linked guides truthful as the system changes.
