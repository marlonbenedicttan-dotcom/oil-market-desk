// Fetch the EIA weekly petroleum stocks and natural gas storage into data/eia-weekly.json.
//
// Why this is not fetched by the Render server: api.eia.gov blocks datacenter egress (Render and
// Cloudflare both get an HTML 403 for a valid key) while GitHub Actions and a residential line get
// JSON 200. So the eia-weekly workflow runs this on a GitHub runner and commits the snapshot; the
// server reads it whenever its own live EIA call comes back empty.
//
//   EIA_API_KEY=... node scripts/fetch-eia-weekly.mjs
//
// Writes only when the numbers changed (a quiet week produces no commit). The file carries no key.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'eia-weekly.json');
const KEY = (process.env.EIA_API_KEY || '').trim();
if (!KEY) { console.error('EIA_API_KEY is not set'); process.exit(2); }

// Same keys and series as INV_SERIES in server.js; the server falls back to them by key.
const STOCKS = {
  crude: 'WCESTUS1',
  cushing: 'W_EPC0_SAX_YCUOK_MBBL',
  gasoline: 'WGTSTUS1',
  distillate: 'WDISTUS1',
  spr: 'WCSSTUS1',
};
const GAS = 'NW2_EPG0_SWO_R48_BCF';
const WEEKS = 320;
const start = new Date(Date.now() - WEEKS * 7 * 864e5).toISOString().slice(0, 10);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// EIA's edge answers a burst with an HTML 403 (no JSON error code) that clears in seconds — one
// request at a time with a gap, and retry a block with backoff. A JSON 403 (API_KEY_INVALID) is a
// real key problem and is not retried.
async function series(route, id) {
  const p = new URLSearchParams({ api_key: KEY, frequency: 'weekly', start });
  p.append('data[0]', 'value');
  p.append('facets[series][]', id);
  p.append('sort[0][column]', 'period');
  p.append('sort[0][direction]', 'asc');
  p.set('length', '1000');
  const url = `https://api.eia.gov/v2/${route}/data/?${p}`;
  const waits = [0, 25000, 60000];
  let lastErr = null;
  for (const wait of waits) {
    if (wait) { console.warn(`${id}: retrying in ${wait / 1000}s`); await sleep(wait); }
    const res = await fetch(url, { headers: { 'User-Agent': 'oil-market-desk/1.0 (github.com/marlonbenedicttan-dotcom/oil-market-desk)', Accept: 'application/json' } });
    const text = await res.text();
    let j = null;
    try { j = JSON.parse(text); } catch { /* HTML block page */ }
    if (res.ok && j) {
      return (j.response?.data || [])
        .map((r) => ({ period: r.period, value: parseFloat(r.value) }))
        .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.period || '') && Number.isFinite(r.value));
    }
    const code = j?.error?.code || null;
    lastErr = new Error(`${id} -> HTTP ${res.status} ${code || (j ? text.slice(0, 100) : 'HTML block')}`);
    if (code === 'API_KEY_INVALID' || code === 'API_KEY_MISSING') break;   // a real key error: do not retry
  }
  throw lastErr;
}

const stocks = {};
let i = 0;
for (const [k, id] of Object.entries(STOCKS)) {
  if (i++) await sleep(8000);              // one request at a time; see the burst note above
  try {
    stocks[k] = await series('petroleum/stoc/wstk', id);
    console.log(`${k.padEnd(11)} ${String(stocks[k].length).padStart(4)} weeks · last ${stocks[k].at(-1)?.period} = ${stocks[k].at(-1)?.value}`);
  } catch (e) {
    console.warn(`${k}: ${e.message} — keeping the previous series if any`);
  }
}
let gas = [];
try {
  await sleep(8000);
  gas = await series('natural-gas/stor/wkly', GAS);
  console.log(`gas         ${String(gas.length).padStart(4)} weeks · last ${gas.at(-1)?.period} = ${gas.at(-1)?.value}`);
} catch (e) {
  console.warn(`gas: ${e.message} — keeping the previous series`);
}

// Keep prior values for any series that failed this run; write only when the numbers changed.
let prev = null;
try { prev = JSON.parse(readFileSync(OUT, 'utf8')); } catch { /* first run */ }
for (const k of Object.keys(STOCKS)) {
  if ((!stocks[k] || !stocks[k].length) && prev?.stocks?.[k]) stocks[k] = prev.stocks[k];
}
if (!gas.length && Array.isArray(prev?.gas)) gas = prev.gas;

const anyStock = Object.values(stocks).some((a) => Array.isArray(a) && a.length);
if (!anyStock && !gas.length) {
  console.error('every series failed — refusing to write an empty snapshot');
  process.exit(1);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
if (prev && same(prev.stocks, stocks) && same(prev.gas, gas)) {
  console.log('unchanged — no write');
  process.exit(0);
}
const out = { updated: new Date().toISOString(), source: 'EIA v2', stocks, gas };
writeFileSync(OUT, JSON.stringify(out) + '\n');
console.log(`wrote data/eia-weekly.json (${Object.values(stocks).reduce((n, a) => n + a.length, 0)} stock points, ${gas.length} gas points)`);
