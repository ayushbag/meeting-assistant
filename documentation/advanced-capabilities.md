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

## Verification

Automated fixture coverage lives in `tests/intelligence-pipelines.test.ts` and
`tests/rag-document-builder.test.ts`. Manual routing probes live in
`scripts/manual/intelligence/`.

Verification performed locally:

- `pnpm.cmd check-types`
- `pnpm.cmd lint` — 0 errors, 2 pre-existing warnings
- `pnpm.cmd test`
- `pnpm.cmd build`

No production deployment or provider-backed live drill was performed for this
capability set.
