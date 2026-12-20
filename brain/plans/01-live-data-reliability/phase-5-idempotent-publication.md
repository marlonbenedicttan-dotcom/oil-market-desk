# Phase 5 — Idempotent publication and bounded retries

Back to [[plans/01-live-data-reliability/overview]]

## Goal

Make retries and reruns converge to the same correct dataset without partial writes or accidental loss of unrelated work.

## Changes

- Give each source operation a bounded retry policy with exponential backoff and an error-class policy: retry transient failures, defer source outages, reject malformed data, and fail code/config errors.
- Build into a run-scoped staging directory or artifact set, validate completely, then promote only the dataset that passed.
- Preserve the last-good committed artifact on failed validation; never publish an empty result as a fresh dataset.
- Record run ID, source versions, input session, output hash, and validation result in the publication report.
- Narrow commit/push retries to owned generated files and preserve unrelated human changes.

## Data structures

- Run manifest: `{ runId, startedAt, inputs, retries, outputs, validation, promotedAt }`.
- Retry decision: `{ operation, attempt, errorClass, delay, finalState }`.

## Verification

### Static

- Add tests for crash-before-promotion, crash-after-promotion, duplicate rerun, concurrent push, empty source response, and malformed output.
- Verify scripts are safe to run twice and do not depend on cache state left by a previous run.

### Runtime

- Re-run a successful market refresh twice and compare output hashes.
- Interrupt a staged run before promotion and confirm the previous committed data remains served.
- Inject transient and permanent provider failures and inspect the final workflow summary.
