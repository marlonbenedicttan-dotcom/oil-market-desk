// Deployment watchdog CLI: checks the live site's health, market board and inventories, prints a
// plain report, optionally writes JSON/issue-body files for the workflow, and exits 1 on failure.
//
//   node scripts/deployment-watchdog.mjs
//   WATCH_URL=http://localhost:4173 node scripts/deployment-watchdog.mjs
//
// Never prints API keys or raw upstream bodies: only status, version, counts and ages.
import { writeFileSync } from 'node:fs';
import { evaluateDeployment, issueBody } from '../src/watchdog.js';

const BASE = (process.env.WATCH_URL || 'https://oil-market-desk.onrender.com').replace(/\/+$/, '');
const TIMEOUT_MS = Number(process.env.WATCHDOG_TIMEOUT_MS) > 0 ? Number(process.env.WATCHDOG_TIMEOUT_MS) : 20_000;

async function getJSON(path) {
  try {
    const res = await fetch(`${BASE}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await res.text();
    if (!res.ok) return { error: `HTTP ${res.status}` };
    try { return JSON.parse(text); } catch { return { error: 'malformed JSON' }; }
  } catch (e) {
    return { error: e?.name === 'TimeoutError' ? `timeout after ${TIMEOUT_MS}ms` : String(e?.message || e) };
  }
}

const [health, market, inventories] = await Promise.all([getJSON('/health'), getJSON('/api/market'), getJSON('/api/inventories')]);
const report = evaluateDeployment({
  health,
  market,
  inventories,
  expectedVersion: process.env.EXPECTED_VERSION || '',
  maxMarketAgeMinutes: Number(process.env.MAX_MARKET_AGE_MINUTES) > 0 ? Number(process.env.MAX_MARKET_AGE_MINUTES) : 15,
  maxPaperAgeDays: Number(process.env.MAX_PAPER_AGE_DAYS) > 0 ? Number(process.env.MAX_PAPER_AGE_DAYS) : 7,
});

for (const c of report.checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name.padEnd(24)} ${c.detail}`);
console.log(`\n${report.ok ? 'healthy' : `${report.failures.length} failed check(s)`} · checked ${report.checkedAt} · version ${report.version || 'unknown'}`);

if (process.env.WATCHDOG_REPORT_FILE) writeFileSync(process.env.WATCHDOG_REPORT_FILE, JSON.stringify(report, null, 2) + '\n');
if (process.env.WATCHDOG_ISSUE_FILE) writeFileSync(process.env.WATCHDOG_ISSUE_FILE, issueBody(report, process.env.WATCHDOG_RUN_URL || ''));
if (!report.ok) process.exit(1);
