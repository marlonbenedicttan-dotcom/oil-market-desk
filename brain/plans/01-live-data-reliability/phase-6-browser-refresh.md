# Phase 6 — Browser refresh lifecycle

Back to [[plans/01-live-data-reliability/overview]]

## Goal

Make the dashboard visibly live when healthy and visibly honest when the last refresh failed or is still pending.

## Changes

- Add an abortable deadline to market and panel requests so a cold Render instance cannot leave a refresh pending forever.
- Track refresh state separately from payload age: `idle`, `refreshing`, `updated`, `unchanged`, `degraded`, and `failed`.
- Keep the last-good board on failure, but show a small non-blocking status such as “Showing data from …; refresh failed; retrying.”
- Decide explicitly which history, brief, calendar, regime, and slow panels refresh on the 10-minute cycle; do not silently leave them session-stable.
- Preserve service-worker network-first behavior for live data and test the grace fallback for slower panels.

## Data structures

- Client refresh state: `{ startedAt, completedAt, responseUpdatedAt, outcome, errorClass, retryAt }`.
- Display status: `{ label, severity, ariaText }` derived from refresh state and payload age.

## Verification

### Static

- Add client tests for visible timers, hidden-tab pause/resume, abort timeout, rejected request, unchanged response, and last-good rendering.
- Add behavioral service-worker tests instead of relying only on source-pattern assertions.

### Runtime

- Use a clean Chrome profile to verify first load, existing-worker load, one-minute repaint, slow response, failed response, and tab visibility changes.
- Confirm the user can tell the difference between “successfully checked but unchanged” and “refresh failed.”
