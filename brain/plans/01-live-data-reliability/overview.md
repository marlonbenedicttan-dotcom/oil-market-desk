# Live Data Reliability Plan

## Context

Marlon's Watchtower has had repeated stale-data and failed-update incidents for about two months. The investigation found several different failure classes rather than one recurring bug:

- The browser once replayed an old service-worker copy of the live market board.
- The visible dashboard refresh loop had weak timeout and error feedback.
- Daily and weekly data jobs were coupled to optional, slow country work.
- FRED and EIA can block the hosting provider or return malformed/error responses.
- Fallback data can look healthy while hiding which provider actually supplied it.
- Freshness checks exist, but deployment outages and some degraded workflows can be too quiet.
- Multiple AI sessions edited and pushed the same branch at the same time, creating avoidable risk.

Some fixes are already deployed: the market board refreshes every minute, FRED has an HTML fallback, optional Korea work has a time limit, and cached panels prefer a quick live response. This plan hardens the whole chain and proves it over time instead of promising that no external provider will ever fail.

## Definition of done

The system is considered reliable when all of these are true:

1. A visible browser refreshes the market board on schedule, with a bounded request and an honest last-good/stale status.
2. Slow or failed optional feeds cannot erase a good dataset or prevent unrelated markets from publishing.
3. Every source fallback is recorded and exposed as degraded/provenance data, not silently presented as primary data.
4. Every dataset has one owner, one cadence policy, one freshness threshold, and one escalation path.
5. A dead deployment, stale dataset, blocked provider, or failed workflow creates a useful alert containing the exact failed check and run URL.
6. Clean-browser, failure-injection, workflow, and live deployment checks all pass, followed by a 14-day observation period without unexplained stale data.

## Scope

### Included

- Browser refresh lifecycle and user-visible stale/error states.
- Service-worker behavior and browser-level verification.
- External feed adapters: Yahoo, FRED, EIA, Treasury, and their fallbacks.
- Provider provenance and source-health reporting.
- GitHub Actions ownership, retries, timeouts, staging, and publication safety.
- Central freshness policy and structured failure reports.
- Repository and deployment watchdogs.
- Production verification and a measured soak period.

### Explicitly excluded

- A visual redesign of the dashboard.
- Replacing every data provider immediately.
- Adding paid data subscriptions before the failure evidence justifies them.
- Treating a successful HTTP 200 with an empty/error payload as healthy.
- Running multiple AI agents against the same production branch concurrently.

## Constraints

- Preserve the current zero-dependency Node/vanilla-JS shape unless a dependency has a clear reliability payoff.
- Keep Render free-tier limits and sleep/wake behavior in mind.
- Keep GitHub Actions as the repository/data automation layer.
- Use the existing Cloudflare Worker boundary only where it improves independence or source access; do not make the keepalive workflow responsible for alerting.
- Keep data publication idempotent and preserve the last known-good artifact.
- Do not put keys in source, URLs, logs, screenshots, or issue bodies.
- The current codebase is indexed, but the graph snapshot predates recent changes. Source files and live behavior are authoritative.

## Architectural choices and alternatives

### Source reliability

- **Direct-only:** simplest, but repeats the current outage pattern.
- **Proxy everything:** can bypass some network blocks, but creates a new single dependency and more operational surface.
- **Chosen: direct primary + bounded fallback + provenance.** Keep direct calls, use the existing FRED/EIA/Treasury fallbacks, classify failures at the boundary, and expose the effective source. Add a proxy only for a provider where live evidence shows it is necessary.

### Workflow structure

- **One large rebuild:** fewer workflow files, but optional work can block unrelated publication.
- **Independent job per market/artifact family:** more files, but clear ownership and recovery.
- **Chosen: split ownership incrementally.** First isolate Korea and other optional work; then move toward one producer per artifact family with explicit dependencies and atomic promotion.

### Watchdog

- **GitHub Actions only:** easy, but it can miss a GitHub outage and shares the same control plane as the data jobs.
- **External monitor only:** independent, but cannot inspect repository artifacts deeply.
- **Chosen: two small watchdogs.** GitHub checks committed data and workflow results; an independent Cloudflare Worker checks the deployed HTTP chain. Both produce deduplicated, actionable alerts.

## Applicable skills

- `workers-best-practices` — source-health/deployment watchdog Worker.
- `wrangler` — only when changing the existing Worker configuration or deployment path.
- `tdd` — focused regression tests for each failure class.
- `review` — final principle-grounded review of the diff and operational contract.
- `show-me-your-work` — decision trail during implementation and live verification.
- `unslop` — user-facing status and alert wording.

## Phases

1. [[plans/01-live-data-reliability/phase-1-baseline-and-change-control]]
2. [[plans/01-live-data-reliability/phase-2-freshness-contract]]
3. [[plans/01-live-data-reliability/phase-3-provider-boundaries]]
4. [[plans/01-live-data-reliability/phase-4-workflow-ownership]]
5. [[plans/01-live-data-reliability/phase-5-idempotent-publication]]
6. [[plans/01-live-data-reliability/phase-6-browser-refresh]]
7. [[plans/01-live-data-reliability/phase-7-watchdogs-and-alerts]]
8. [[plans/01-live-data-reliability/phase-8-production-proof]]

## Project-level verification

```sh
export PATH="$HOME/.local/node/bin:$PATH"
npm test
npm run check:boot
npm run test:code
npm run test:data
npm run audit:all
node scripts/check-freshness.mjs
node scripts/audit-freshness.mjs
```

Also run the new failure-injection tests, dispatch the isolated workflows manually, exercise the deployed page in a clean Chrome profile, and retain the live evidence in the implementation decision log. A green local test run alone is not completion.
