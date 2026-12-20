# Phase 4 — Workflow ownership and isolation

Back to [[plans/01-live-data-reliability/overview]]

## Goal

Stop optional or slow country work from blocking unrelated datasets and make every published artifact have one clear owner.

## Changes

- Build an ownership table from the freshness registry and compare it with every GitHub workflow's writes.
- Separate Korea/DART work from the US/company publication path, or make it a separately committed artifact with its own status and freshness owner.
- Apply the same isolation rule to other optional markets, audits, chart stores, and search artifacts where one job currently owns too much.
- Keep concurrency groups explicit and ensure a rerun cannot publish an older snapshot over a newer one.
- Make workflow summaries state which datasets published, deferred, degraded, or were skipped.

## Data structures

- Workflow manifest: `{ workflow, inputs, outputs, cadence, concurrencyKey, timeout, failurePolicy }`.
- Publication result: `{ runId, dataset, commit, state, changedFiles, sourceSummary }`.

## Verification

### Static

- Extend `tests/workflows.test.js` to assert ownership, timeout, concurrency, ordering, and optional-step isolation.
- Confirm every generated file has exactly one normal producer or an explicitly serialized chain.

### Runtime

- Simulate a hung DART step and confirm US publication still completes while Korea is marked degraded.
- Dispatch the weekly workflow manually and verify it publishes after the capped optional step rather than timing out the entire job.
