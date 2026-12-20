# Phase 8 — Production rollout and proof

Back to [[plans/01-live-data-reliability/overview]]

## Goal

Deploy in controlled steps and prove the full chain in production before calling the issue solved.

## Changes

- Run the complete local verification suite and the new failure-injection tests.
- Deploy the server and frontend first, then the workflow changes, then the independent watchdog. Keep each change reversible.
- Manually dispatch the formerly failing weekly workflow and at least one market refresh; confirm output, commit, workflow summary, and deployed API version.
- Verify the EIA WAF path, FRED fallback path, a Yahoo transient failure, a DART timeout, and a deployment outage in controlled test environments or fixtures.
- Run a 14-day soak report with daily checks for refresh latency, unchanged-vs-failed refreshes, dataset age, provider fallback ratio, workflow outcomes, and alert recovery.
- Update `HANDOFF.md` with the final ownership table, thresholds, failure modes, and exact runbook commands.

## Data structures

- Soak report: `{ day, deployVersion, browserRefreshes, datasetStates, providerStates, workflowStates, alerts, unexplainedFailures }`.
- Release gate: `{ localTests, workflowTests, browserSmoke, liveEndpoints, manualRuns, soakDays, result }`.

## Verification

### Static

- `npm test` and all project checks pass.
- Workflow YAML and Worker deployment dry runs pass.
- Final review confirms no duplicate thresholds, hidden fallback labels, unsafe secret logging, or concurrent branch writers.

### Runtime

- Live browser test proves an actual DOM repaint after a scheduled refresh, not only a changing JSON timestamp.
- Live API test proves market data, fallback-backed physical data, and source diagnostics.
- Manual workflow runs prove successful publication and safe degradation.
- The 14-day soak completes with no unexplained stale-data incident; if one occurs, fix it and restart the clock.
