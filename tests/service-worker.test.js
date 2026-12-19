// The price board is the one panel a reader watches tick, and it froze for days because the service
// worker cached it stale-while-revalidate and never wrote the refresh: the cached copy was returned,
// the event ended, and the background `c.put` was dropped. The payload's own dates stayed valid, so
// every freshness check passed while the page repainted the same prices.
//
// These are static guards, so the regression cannot ship again without a red test. The live behaviour
// (two reads a minute apart, the second advancing) is checked against the deployed site by
// scripts/check-freshness.mjs, which the daily data-freshness job runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(here, '..', f), 'utf8');
const SW = read('public/sw.js');
const APP = read('public/app.js');
const SERVER = read('server.js');

// The stale-while-revalidate list, parsed from the worker itself rather than copied here.
function swrPaths() {
  const block = /const API_SWR = new Set\(\[([\s\S]*?)\]\);/.exec(SW);
  assert.ok(block, 'the worker declares an API_SWR set');
  // Only strings that are paths: the block's comment carries apostrophes.
  return [...block[1].matchAll(/'((?:\/api\/)[a-z-]+)'/g)].map((m) => m[1]);
}

test('the live price board is network-first, not stale-while-revalidate', () => {
  const swr = swrPaths();
  assert.ok(!swr.includes('/api/market'), `/api/market must not be cached (it is in ${swr.join(', ')})`);
  // A one-visit-old copy is invisible for these; they are the panels SWR exists for.
  for (const p of ['/api/brief', '/api/calendar', '/api/history', '/api/home']) {
    assert.ok(swr.includes(p), `${p} belongs in the SWR list`);
  }
});

test('a cached API refresh is kept alive until the copy is written', () => {
  const api = SW.indexOf("if (url.pathname.startsWith('/api/'))");
  assert.ok(api > -1, 'the worker handles /api/*');
  const branch = SW.slice(api, api + 1200);
  assert.match(branch, /waitUntil\(/, 'the cache write must be handed to waitUntil, or the worker can stop before it lands');
  // The write happens inside the waitUntil chain, not in a floating promise after the response.
  assert.match(branch, /caches\.open\(CACHE\)\.then\(\(c\) => c\.put/);
});

test('a cached panel shows the live copy when the server answers, the cached copy only after the grace window', () => {
  const grace = /const SWR_GRACE_MS = (\d+);/.exec(SW);
  assert.ok(grace, 'the worker declares a grace window');
  assert.ok(Number(grace[1]) > 0 && Number(grace[1]) <= 1500, `the grace window must stay short, got ${grace[1]} ms`);
  assert.match(SW, /setTimeout\(\(\) => settle\(hit\), SWR_GRACE_MS\)/, 'the cached copy is the timeout fallback');
  assert.match(SW, /network\.then\(\(res\) => settle\(res && res\.ok \? res : hit\)\)/, 'a quickly answered network refresh wins over the cached copy');
});

test('the service-worker cache is versioned so a fixed worker replaces the broken one', () => {
  const m = /const CACHE = '([^']+)'/.exec(SW);
  assert.ok(m, 'CACHE is declared');
  assert.match(m[1], /^oil-desk-v\d+$/, `CACHE should carry a version, got ${m[1]}`);
});

test('the client refreshes the board every minute while the tab is visible', () => {
  assert.match(APP, /let nextRefresh = 60;/, 'the countdown starts at 60 s');
  assert.match(APP, /nextRefresh = 60; refreshLive\(\)/, 'the refresh resets to 60 s');
  assert.match(APP, /const visible = \(\) => document\.visibilityState !== 'hidden'/);
  const timer = /setInterval\(\(\) => \{\s*if \(!visible\(\)\) return;[\s\S]{0,400}?nextRefresh -= 5;/.exec(APP);
  assert.ok(timer, 'the live-refresh interval is gated on visibility');
  assert.ok(!/\bfetch\('\/health'/.test(APP), 'the client must not ping /health: an open tab kept the free instance awake around the clock');
});

test('the server serves the board at a one-minute quote cache and a short stale window', () => {
  const paper = /const paperFor = \(b\) => \(b\.paper \? cached\('p:' \+ b\.paper, (\d+)_000,/.exec(SERVER);
  assert.ok(paper, 'paperFor declares a TTL in thousands');
  assert.ok(Number(paper[1]) <= 60, `futures quotes may not be cached longer than a minute (got ${paper[1]}k ms)`);
  const market = /const getMarket = \(\) => cachedSWR\('market', (\d+)_000, buildMarket, (\d+) \* 60_000\)/.exec(SERVER);
  assert.ok(market, 'getMarket declares TTL and stale window');
  assert.ok(Number(market[1]) <= 60, `the board TTL must be a minute or less (got ${market[1]}s)`);
  assert.ok(Number(market[2]) <= 2, `a stale board may be served for at most two minutes (got ${market[2]}m)`);
});
