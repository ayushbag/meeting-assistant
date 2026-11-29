# Manual probes

These scripts are debugging probes, not automated tests. Automated coverage
lives in `tests/` and runs with `pnpm test`.

Many probes call live providers or local services, so run them deliberately:

```powershell
pnpm --dir apps/worker exec tsx ../../scripts/manual/rag/test-chunker.ts
```

Keep new assertions in `tests/` rather than adding more files here.
