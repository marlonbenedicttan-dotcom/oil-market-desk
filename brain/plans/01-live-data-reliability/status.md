# Live Data Reliability — Status

Updated: 2026-12-20T04:15:00Z

## Done
- Phase 1 baseline and change control.
- Phase 2 centralized freshness policy and workflow report.
- Phase 6 browser refresh timeout and honest failure status; SWR network grace.
- Phase 7 30-minute deployment watchdog with deduplicated durable issues; alert path tested end to end.
- EIA outage resolved (descriptive User-Agent; snapshot backstop verified).
- Freshness workflow YAML restored and guarded by tests.

## In progress
- Phase 8 soak: 2026-12-20T04:00Z → 2027-01-03T04:00Z. No open issues at start.

## Remaining lower-priority
- Phase 3: expose precise EIA-vs-FRED provenance in API labels beyond the current static `physicalSource`.
- Phase 4: move optional Korea/DART work into its own workflow owner if it blocks weekly publication again.
- Phase 5: further narrow retry/staging policies per market where evidence justifies it.
