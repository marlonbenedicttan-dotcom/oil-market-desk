# Phase 2 — Freshness contract

Back to [[plans/01-live-data-reliability/overview]]

## Goal

Replace scattered, drifting freshness rules with one explicit policy that every checker, workflow, API, and alert uses.

## Changes

- Inventory every published dataset and artifact family: market prices, company data, filings, macro snapshots, charts, search indexes, and inventories.
- Create one machine-readable freshness registry with owner workflow, expected cadence, trading-session/calendar rule, maximum age, source-session requirement, and escalation severity.
- Make `scripts/check-freshness.mjs`, `scripts/audit-freshness.mjs`, workflow issue text, and tests consume that registry.
- Separate build age from observation age, source availability, row coverage, and intentional exceptions.
- Define the contract for a degraded but usable result versus an invalid result.

## Data structures

- Freshness policy entry: `{ dataset, owner, cadence, maxBuildAge, maxObservationAge, calendar, severity, exceptions }`.
- Check result: `{ dataset, state, observedAt, age, reason, evidence }` with `fresh|degraded|stale|invalid|unreachable` states.

## Verification

### Static

- Add unit tests for weekend/holiday, source-lag, carried-forward rows, stale snapshots, and missing artifacts.
- Assert no production checker keeps a duplicate threshold outside the registry.

### Runtime

- Run the checker against fixtures for fresh data, stale data, a fresh build containing an old session, malformed data, and an unreachable deployment.
- Confirm the generated report names the exact dataset and threshold that failed.
