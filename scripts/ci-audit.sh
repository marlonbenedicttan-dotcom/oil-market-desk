#!/usr/bin/env bash
# Run a data audit. A failed audit keeps the previous dataset and exits green: one source/data
# condition is a warning, not a red workflow. Code/CI errors are still caught by the code tests.
#
# But a deferral is a retry only while the published dataset is still inside its cadence. The calling
# job passes DEFER_GUARD (e.g. "data/indonesia.json:60"); once HEAD's data is past that age, the same
# deferral is an outage and the run fails — see scripts/defer-guard.mjs.
set +e
"$@"
status=$?
if [ "$status" -eq 0 ]; then
  exit 0
fi
echo "::warning::audit failed — keeping the previous dataset; the next run retries"
git checkout -- data/ 2>/dev/null || true
if [ -n "${DEFER_GUARD:-}" ]; then
  # shellcheck disable=SC2086
  node scripts/defer-guard.mjs $DEFER_GUARD || exit 1
fi
exit 0
