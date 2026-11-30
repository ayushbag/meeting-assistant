# Contributing

Thanks for working on MeetingLens.

## Before you start

1. Read [README.md](README.md) and [documentation/setup.md](documentation/setup.md).
2. Create local `.env` files from the committed examples. Never commit credentials.
3. Start dependencies with `docker compose up -d`.
4. Install with `pnpm install --frozen-lockfile`, generate the Prisma client with `pnpm generate`, and apply migrations with `pnpm --filter @repo/db migrate:deploy`.

## Working style

- Work on one task at a time and verify it before moving on.
- Keep changes scoped to the web application: the Chrome extension, teams/workspaces, billing, analytics dashboards, calendar/Zoom/Meet integrations, and mobile apps are not in the current scope.
- Keep shared media validation in `@repo/media` and call it from both the API and worker.
- Do not use “phase” wording in code or commit messages.
- Keep shared UI components in `packages/ui`; do not duplicate Button, Card, Input, or Select inside `apps/web`.
- Keep Prisma access behind `@repo/db/repositories`. Services should not call `prisma.*` directly.
- Preserve the Tailwind theme order in the web stylesheet: `@import "tw-animate-css";`, then `@theme inline`, then `:root` and `.dark`, and keep the `@source '../../../packages/ui/src';` line.
- Keep `docs/` local-only. It is ignored and must never be committed. Committed operator documentation belongs in `documentation/`.

## Commands

Run all four gates before opening a pull request:

```bash
pnpm check-types
pnpm lint
pnpm test
pnpm build
```

On Windows, use `pnpm.cmd`.

Gated suites can be enabled locally:

```bash
RUN_INTEGRATION_TESTS=1 RUN_E2E_TESTS=1 \
E2E_API_URL=http://localhost:3000/api \
E2E_MEDIA_PATH=/path/to/sample.wav \
pnpm test
```

## Tests

- Use Vitest for new tests.
- Put unit tests in `tests/` or beside the package code where the existing suite does.
- Mock repositories rather than Prisma when testing services.
- Do not print provider keys or user tokens in logs or test output.
- Gated integration and e2e tests must remain skipped unless explicitly enabled.

## Migrations

- Make additive and nullable changes first.
- Put destructive changes in a later release.
- Never down-migrate automatically.
- Roll the application back before reversing any database change.
- Run `pnpm --filter @repo/db migrate:diff` and document the rollback in `documentation/migrations-and-backups.md`.

See [documentation/deployment.md](documentation/deployment.md) for the release health gate and rollback procedure.

## Commits

- Use conventional prefixes such as `feat:`, `fix:`, `test:`, `refactor:`, `docs:`, and `ci:`.
- Write messages that explain why the change exists.
- Do not include “phase” in commit messages.
- Do not commit `docs/`, `.env` files, build output, or secrets.

## Pull request checklist

- [ ] All four gates pass.
- [ ] New behavior has a test where practical.
- [ ] No secrets, tokens, or user data are included.
- [ ] `README.md` and `documentation/` remain truthful.
- [ ] `git ls-files docs` is empty.
- [ ] Commit messages remain scoped and free of “phase” wording.
