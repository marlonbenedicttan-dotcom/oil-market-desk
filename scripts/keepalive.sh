#!/bin/zsh
# Warm the deployed instance for a session you are about to read.
#
# READ THIS FIRST: the Render free plan is 750 instance hours a MONTH across the workspace, and a month
# is 720-744 hours. A ping loop that runs around the clock spends the whole allowance and the service
# is SUSPENDED before the month ends (that happened on 30 Nov 2026). Do NOT schedule this script, and
# do not point an uptime monitor at /health: the free tier cannot be kept awake 24/7.
#
# The scheduled wake is workers/keepalive (Cloudflare), and it runs only inside a month-sized window
# (04:00-24:00 SGT for 31 days, 03:00-24:00 for 30 days; capped at 640 h/month). This script is
# for the edge case: you want the desk warm outside that window, for as long as you are actually using
# it. Stop it when you are done.
#
# Usage
#   ./scripts/keepalive.sh                       # one ping (wakes the instance, ~20-30s)
#   ./scripts/keepalive.sh --loop                # ping every 10 min UNTIL YOU STOP IT (not a daemon)
#   UPTIME_URL=https://example.com/health ./scripts/keepalive.sh
set -u

URL="${UPTIME_URL:-https://oil-market-desk.onrender.com/health}"

ping_once() {
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 90 "$URL" 2>/dev/null || echo 000)
  printf '%s  http=%s  %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$code" "$URL"
}

if [[ "${1:-}" == "--loop" ]]; then
  echo "keeping $URL warm every 10 minutes — Ctrl-C to stop"
  while true; do ping_once; sleep 600; done
else
  ping_once
fi
