# Phase 1 — Baseline and change control

Back to [[plans/01-live-data-reliability/overview]]

## Goal

Create one trustworthy before-picture and prevent concurrent edits from invalidating the work.

## Changes

- Record the current production commit, Render version, `/health`, `/api/market`, `/api/analogue`, source diagnostic, latest workflow runs, and visible browser behavior.
- Capture one clean-profile browser baseline: initial paint, service-worker version, market request, 60-second refresh, hidden-tab behavior, and the visible stale/error state.
- Create a single implementation branch/worktree and require one writer for the production branch. Preserve unrelated untracked mockups and user changes; do not reset or overwrite them.
- Start an append-only decision log for implementation checkpoints, failures, reruns, and live evidence.

## Data structures

- Baseline record: `{ commit, deployedVersion, capturedAt, endpoints, workflows, browserEvidence }`.
- Decision log: TSV with one row per decision or verification checkpoint.

## Verification

### Static

- Confirm the baseline commit and deployed version match or document the difference.
- Confirm all baseline artifacts are saved outside generated data and do not contain secrets.

### Runtime

- Reproduce the live browser refresh with a clean profile.
- Record one intentional provider failure and confirm the current behavior before changing it.
- Confirm that a second agent cannot silently push during the implementation window.
