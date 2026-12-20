# Phase 7 — Watchdogs and actionable alerts

Back to [[plans/01-live-data-reliability/overview]]

## Goal

Detect stale data, blocked sources, failed workflows, and dead deployments independently and explain exactly what needs attention.

## Changes

- Add a repository watchdog that reads the central freshness registry, workflow results, publication manifests, and committed artifacts.
- Add a deployment watchdog outside Render that checks `/health`, `/api/market`, a representative fallback-backed endpoint, version, response shape, and freshness.
- Extend health/source diagnostics with compact provider state; never expose keys or raw upstream bodies.
- Produce one structured report artifact and one deduplicated GitHub issue per failure class/dataset, including failed check, evidence, run URL, first-seen time, and recovery time.
- Treat total deployment unavailability as a failure, not a skipped check. Keep keepalive non-failing and separate from alerting.

## Data structures

- Watchdog report: `{ checkedAt, deployment, datasets, providers, workflows, failures, recoveries }`.
- Alert identity: `{ class, datasetOrProvider, fingerprint, firstSeenAt, lastSeenAt, state }`.

## Verification

### Static

- Add fixtures for HTTP 500, timeout, malformed JSON, stale version, stale dataset, provider WAF, and recovery.
- Assert issue bodies contain evidence and never contain secrets; assert deduplication and recovery closure.

### Runtime

- Run both watchdogs against healthy and intentionally broken endpoints.
- Confirm an alert is raised once, updated rather than duplicated, and closed with a specific recovery message.
- Verify the deployment watchdog uses a control plane independent from the Render origin.
