# Phase 3 — Provider boundaries and provenance

Back to [[plans/01-live-data-reliability/overview]]

## Goal

Make provider failures understandable and safe at the network boundary, without allowing a fallback to masquerade as a healthy primary source.

## Changes

- Refactor Yahoo, FRED, EIA, and Treasury adapters around one boundary result containing data, effective source, attempt time, observation time, fallback-used flag, error class, and cache age.
- Classify timeout, rate limit, WAF/HTML block, invalid key, malformed payload, empty-valid response, and stale response separately.
- Preserve the existing last-good behavior, but carry provenance through `spotSeries`, inventories, regime/risk rows, `/api/market`, and related responses.
- Correct labels such as EIA-vs-FRED so the UI and diagnostics say what actually supplied the number.
- Keep secrets and provider response bodies out of logs and user-facing alerts.

## Data structures

- Provider result: `{ data, provider, effectiveSource, state, fetchedAt, observedAt, fallbackUsed, errorClass }`.
- Source-health row: `{ provider, series, state, lastSuccessAt, lastAttemptAt, lastObservationDate, failureCount, fallbackUsed }`.

## Verification

### Static

- Add tests for successful primary fetch, fallback fetch, WAF HTML, invalid key, timeout, malformed JSON, empty response, and stale cached response.
- Assert API responses preserve backward-compatible data fields while adding explicit optional provenance fields.

### Runtime

- Run the live source diagnostic and verify EIA WAF status, FRED fallback success, and effective-source labels.
- Force each provider failure locally and confirm the market board remains usable without falsely reporting the primary source as healthy.
