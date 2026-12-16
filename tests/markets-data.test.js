// Cross-market integrity: the numbers on the three market pages have to add up.
//
// Every check here corresponds to a bug that actually shipped once — a negative market cap, a preferred
// share class counted as a company, a total that did not equal the sum of its parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(ROOT, 'data', f), 'utf8'));
// The dataset from the last commit: what the site is serving right now. In the refresh workflow the
// working tree holds the freshly built file and HEAD is the old one, so a test can tell a name this
// run left behind (a half-finished refresh) from one that was already stale because it has not
// traded in weeks (delisted, halted, no prints). In a plain checkout the two are the same.
function previous(file) {
  try {
    // The datasets are big (companies.json 13.5 MB, korea.json 31 MB) and execFileSync's default
    // buffer is 1 MB: without maxBuffer the call throws ENOBUFS, the catch returns null, and the test
    // silently fell back to counting every dormant line — which is how the 16 Dec run saw "16 prices
    // left behind" and refused to publish again.
    return JSON.parse(execFileSync('git', ['show', `HEAD:data/${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch { return null; }
}
const idOf = (c) => String(c.ticker || c.code || '');
const modalOf = (rows, field) => {
  const n = new Map();
  for (const r of rows) if (r[field]) n.set(r[field], (n.get(r[field]) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
};

const us = read('companies.json').companies || [];
const jp = read('japan.json');
const kr = read('korea.json');

const listedUs = us.filter((c) => !c.shareClass && c.ticker);
const listedJp = (jp.companies || []).filter((c) => !c.shareClass);
const listedKr = kr.companies || [];

test('no market carries a negative price or market cap', () => {
  for (const [name, rows] of [['us', listedUs], ['jp', listedJp], ['kr', listedKr]]) {
    const bad = rows.filter((c) => (c.price != null && c.price < 0) || (c.marketCap != null && c.marketCap < 0));
    assert.equal(bad.length, 0, `${name}: ${bad.length} negative values (${bad.slice(0, 3).map((c) => c.ticker).join(' ')})`);
  }
});

test('Japan counts companies, not securities', () => {
  assert.equal(jp.market.companies, listedJp.length, 'market.companies disagrees with the listed count');
  const pref = (jp.companies || []).filter((c) => /preferred stock|shares of preferred/i.test(c.name || ''));
  assert.ok(pref.length === 0 || pref.every((c) => c.shareClass), 'a preferred share class is not flagged');
});

test('market totals equal the sum of their constituents', () => {
  const jpSum = listedJp.reduce((a, c) => a + (c.marketCap || 0), 0);
  assert.ok(Math.abs(jpSum / jp.market.totalCap - 1) < 1e-6, 'Japan total cap does not reconcile');
  const krSum = listedKr.reduce((a, c) => a + (c.marketCap || 0), 0);
  assert.ok(Math.abs(krSum / kr.market.totalCap - 1) < 1e-6, 'Korea total cap does not reconcile');
});

test('sector totals add up to the market total', () => {
  for (const [name, m] of [['jp', jp.market], ['kr', kr.market]]) {
    const sum = (m.sectors || []).reduce((a, s) => a + (s.cap || 0), 0);
    assert.ok(Math.abs(sum / m.totalCap - 1) < 1e-6, `${name}: sector caps do not add up to the market total`);
  }
});

test('a published share count reconciles with the published market cap', () => {
  // Korea publishes the count the cap was actually built from, so price × shares must equal the cap.
  const bad = listedKr.filter((c) => c.shares > 0 && c.price > 0 && c.marketCap > 0
    && Math.abs(c.marketCap / (c.price * c.shares) - 1) > 0.01);
  assert.equal(bad.length, 0, `${bad.length} Korean caps disagree with price × shares (${bad.slice(0, 3).map((c) => c.ticker).join(' ')})`);
});

test('ROE is only shown where book equity is positive', () => {
  // Dividing by negative equity flips the sign, so a profitable company would print a loss-like ROE.
  const bad = listedKr.filter((c) => c.roe != null && c.pb == null && c.roe > 100);
  assert.equal(bad.length, 0, `${bad.length} Korean companies show a large positive ROE without a P/B (${bad.slice(0, 3).map((c) => c.ticker).join(' ')})`);
});

test('prices are current and not a half-finished refresh', () => {
  // The quote endpoint rolls over symbol by symbol, so a file built during the rollover can hold two
  // adjacent sessions; a dormant name can sit further back. What must not happen is a cohort left on
  // an older date (a half-finished refresh), or a file built on last week's session.
  const check = (rows, field, label, prevRows = null) => {
    const days = rows.map((c) => c[field]).filter(Boolean);
    assert.ok(days.length, `${label}: prices are dated`);
    const counts = new Map();
    for (const d of days) counts.set(d, (counts.get(d) || 0) + 1);
    const ranked = [...counts].sort((a, b) => b[1] - a[1]);
    const [modal, modalCount] = ranked[0];
    const spread = ranked.map(([d, n]) => `${d}×${n}`).join(' ');
    // Age is deliberately not asserted here: scripts/check-freshness.mjs owns the calendar gate.
    // A CI run must not fail merely because a market is between its close and its refresh window —
    // that is a scheduling alert, not a broken dataset. This test keeps the half-finished-refresh
    // contract: one session must dominate and no cohort may sit more than a session behind.
    assert.ok(modalCount / days.length >= 0.5, `${label}: no session dominates — ${spread}`);
    // One day apart is the rollover. Further back is a straggler, and a real cohort of them means the
    // refresh stopped halfway.
    const behind = (r) => r[field] && Math.abs(Date.parse(r[field]) - Date.parse(modal)) > 864e5;
    const stragglers = rows.filter(behind);
    // Only a name that was on the FRESH session of the previous published file can be left behind by
    // this run. A dormant line (already weeks old before the run) is not evidence of a half-finished
    // refresh — and on 16 Dec 2026 there were 17 of them, so counting them against a 1% tolerance
    // (15 names) blocked every publish. Without the previous file, count every straggler as before.
    const prevModalDate = prevRows ? modalOf(prevRows, field) : null;
    const freshBefore = prevRows ? new Set(prevRows.filter((r) => r[field] && r[field] === prevModalDate).map(idOf)) : null;
    const regressed = freshBefore
      ? stragglers.filter((r) => freshBefore.has(idOf(r))).length
      : stragglers.length;
    assert.ok(regressed / days.length <= 0.01,
      `${label}: ${regressed} prices left behind ${modal}${freshBefore ? ` (${stragglers.length} stragglers in total, ${stragglers.length - regressed} were already dormant)` : ''} — ${spread}`);
  };
  const prevUs = previous('companies.json');
  const prevJp = previous('japan.json');
  const prevKr = previous('korea.json');
  check(listedUs, 'priceAsOf', 'US', prevUs?.companies?.filter((c) => !c.shareClass && c.ticker) || null);
  check(listedJp, 'priceDate', 'Japan', prevJp?.companies?.filter((c) => !c.shareClass) || null);
  check(listedKr, 'priceDate', 'Korea', prevKr?.companies || null);
});
