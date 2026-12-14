import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILTER_FIELDS, projectZa } from '../src/project.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(ROOT, 'data', f), 'utf8'));
const za = read('southafrica.json');
const list = read('southafrica-list.json');
const snap = read('southafrica-universe.json');

const EXCLUDED = new Set(['BHG', 'S32', 'INP', 'AGL', 'MNP', 'QLT', 'SOLBE1', 'FTB', 'EMN', 'RTO', 'AON', 'BRN', 'NY1', 'FDETNQ']);

test('the JSE build has a real universe', () => {
  assert.ok(za.companies.length > 200, `only ${za.companies.length} companies`);
  assert.equal(za.currency, 'ZAR');
  assert.ok(za.fx && za.fx.rate > 5 && za.fx.rate < 30, `USD/ZAR ${za.fx && za.fx.rate}`);
  assert.equal(za.indexName, 'JSE All Share');
  // The vendor's exchange file grows as listings come (the 14 Dec run carried 245 rows, up from 244),
  // so an exact pin turns a new listing into a failed publish. The invariant is that the recorded count
  // describes the rows the snapshot ships, inside a band that catches a collapsed fetch.
  assert.equal(snap.count, (snap.rows || []).length, 'the snapshot count describes its rows');
  assert.ok(snap.count >= 230 && snap.count <= 270, `universe snapshot ${snap.count} rows`);
});

test('foreign-secondary lines are flagged and sourced, the exclusions are out', () => {
  const primary = za.companies.filter((c) => !c.foreignSecondary);
  const secondary = za.companies.filter((c) => c.foreignSecondary);
  assert.ok(secondary.length >= 20, `only ${secondary.length} secondary lines`);
  // EPS (Eastern Platinum) is in the exchange snapshot's secondary map, but the vendor serves no
  // current statement page for its TSX line, so the build drops it instead of inventing a ratio.
  // The count assertion below still requires the rest of the foreign-secondary lens.
  for (const code of ['CFR', 'PRX', 'ANH', 'ANG', 'BTI', 'GLN', 'N91', 'BYI', 'CNP', 'MCZ']) {
    assert.ok(secondary.some((c) => c.code === code), `${code} is missing from the secondary lens`);
  }
  for (const c of secondary) {
    assert.ok(c.secondarySource, `${c.code}: no source`);
    assert.ok(c.secondaryExchange, `${c.code}: no exchange`);
    assert.equal(c.currency, 'ZAR', `${c.code}: not priced in rand`);
  }
  for (const c of za.companies) assert.ok(!EXCLUDED.has(c.code), `${c.code} is excluded by decision`);
  assert.equal(za.market.primary, primary.length);
  assert.equal(za.market.secondary, secondary.length);
  assert.equal(za.market.listed, za.companies.length);
  assert.equal(za.market.companies, za.companies.length);
  assert.equal(za.audit.primaryCount, primary.length);
  assert.equal(za.audit.secondaryCount, secondary.length);
});

test('the price is the JSE line, calibrated to the exchange list in rand', () => {
  let checked = 0;
  for (const c of za.companies) {
    if (!(c.vendorPrice > 0) || !(c.price > 0)) continue;
    checked++;
    // The list prints cents; the dataset is rand. Yahoo's own unit varies by line.
    assert.ok(Math.abs(c.price / (c.vendorPrice / 100) - 1) < 0.02, `${c.code}: ${c.price} vs list ${c.vendorPrice / 100}`);
  }
  assert.ok(checked > 200, `only ${checked} prices compared`);
});

test('the cap is the vendor company total in rand', () => {
  let checked = 0;
  for (const c of za.companies) {
    if (!(c.vendorCap > 0) || !(c.marketCap > 0)) continue;
    checked++;
    assert.ok(Math.abs(c.marketCap / c.vendorCap - 1) < 0.02, `${c.code}: ${c.marketCap} vs ${c.vendorCap}`);
  }
  assert.ok(checked > 200, `only ${checked} caps compared`);
});

test('every published ratio reproduces from its own inputs', () => {
  const rates = (za.fx && za.fx.rates) || {};
  const capReport = (c) => {
    if (!c.reportCurrency || c.reportCurrency === 'ZAR') return c.marketCap;
    if (!rates.ZAR || !rates[c.reportCurrency]) return null;
    return c.marketCap * (rates[c.reportCurrency] / rates.ZAR);
  };
  let checked = 0;
  for (const c of za.companies) {
    const cap = capReport(c);
    const ni = c.netIncomeTTM;
    if (c.pe != null && cap != null) {
      checked++;
      assert.ok(ni > 0, `${c.code}: a P/E on a loss`);
      assert.ok(Math.abs(c.pe - cap / ni) / (cap / ni) < 0.03, `${c.code}: P/E ${c.pe} vs ${(cap / ni).toFixed(2)}`);
    }
    const eq = c.reports && c.reports.latest && (c.reports.latest.equityCommon ?? c.reports.latest.equity);
    if (c.pb != null && cap != null) {
      assert.ok(eq > 0, `${c.code}: P/B on negative equity`);
      const want = cap / eq;
      assert.ok(Math.abs(c.pb - want) <= 0.005 + Math.abs(want) * 0.03, `${c.code}: P/B ${c.pb} vs ${want.toFixed(4)}`);
    }
  }
  assert.ok(checked > 100, `only ${checked} P/Es checked`);
});

test('a missing vendor TTM is built from the latest two half-years', () => {
  // stockanalysis serves only annual columns for some JSE issuers (Richemont is the obvious one).
  // The build must expose a trailing figure from the two half-year filings, not silently label the
  // fiscal year as if it were the only option.
  const cfr = za.companies.find((c) => c.code === 'CFR');
  assert.ok(cfr, 'CFR is missing');
  assert.equal(cfr.peBasis, 'TTM');
  const halves = (cfr.quarters || []).slice(-2);
  assert.equal(halves.length, 2, 'CFR has two half-year columns');
  // stockanalysis sometimes serves only annual columns for CFR and sometimes adds its own trailing
  // column. Either route is valid; what must never happen is the fiscal year being labelled TTM.
  if (cfr.ttmComputed === '2 half-years') {
    // The trailing figure ends at the latest half, not at a fixed year-end: a new interim moves it.
    assert.equal(cfr.netIncomeTTMAsOf, halves[1].d);
  } else {
    assert.ok(cfr.ttmComputed == null || cfr.ttmComputed === 'vendor trailing view',
      `CFR: unexpected TTM construction ${cfr.ttmComputed}`);
    assert.ok(cfr.reports && cfr.reports.ttmEnd, 'CFR has a vendor TTM with no end date');
  }
  assert.ok(cfr.netIncomeTTM != null, 'CFR has no trailing net income');
  assert.ok(cfr.netIncomeTTMAsOf >= '2026-03-31', 'the trailing figure is at least the March 2026 year end');
  // The count is a mix, not a fixed number: when the vendor publishes its own trailing column the build
  // uses that, so an improvement in vendor coverage legitimately shrinks the half-year route (it fell
  // from 102 to 81 on 2026-12-12, which is what kept this workflow from publishing for two weeks). The
  // invariant that matters is per-company and is asserted below; this floor only catches the route
  // disappearing altogether.
  const computed = za.companies.filter((c) => c.ttmComputed === '2 half-years');
  assert.ok(computed.length > 25, `only ${computed.length} half-year trailing figures`);
  for (const c of computed) {
    const q = (c.quarters || []).slice(-2);
    assert.equal(q.length, 2, `${c.code}: not two half-years`);
    const sum = q.reduce((a, x) => a + (x.netIncome || 0), 0);
    assert.equal(c.netIncomeTTM, sum, `${c.code}: TTM does not equal the two halves`);
    assert.equal(c.netIncomeTTMAsOf, q[1].d, `${c.code}: TTM end is not the latest half`);
    assert.equal(c.peBasis, 'TTM', `${c.code}: computed trailing profit is labelled ${c.peBasis}`);
  }
  // A lagging/inconsistent half-year table falls through to stockanalysis's own ?p=trailing view.
  const rolling = za.companies.filter((c) => c.ttmComputed === 'vendor trailing view');
  assert.ok(rolling.length >= 1, 'no company used the vendor trailing view');
  for (const c of rolling) {
    assert.equal(c.peBasis, 'TTM', `${c.code}: vendor trailing profit is labelled ${c.peBasis}`);
    assert.equal(c.netIncomeTTMAsOf, c.reports.ttmEnd, `${c.code}: TTM end does not match the trailing view`);
    assert.ok(c.netIncomeTTM != null, `${c.code}: vendor trailing view has no net income`);
  }
  const fsr = za.companies.find((c) => c.code === 'FSR');
  assert.equal(fsr.peBasis, 'TTM', 'FirstRand must be on a trailing basis');
  assert.equal(fsr.ttmComputed, 'vendor trailing view');
});

test('a bank ships no operating margin and no free cash flow', () => {
  for (const c of za.companies) {
    if (c.bankLike) assert.equal(c.opMargin, null, `${c.code} is bank-like with an op margin`);
    if (c.financial) {
      assert.equal(c.fcf, null, `${c.code} is a financial with free cash flow`);
      assert.equal(c.fcfYield, null, `${c.code} is a financial with an FCF yield`);
    }
  }
});

test('totals and sectors cover every JSE line', () => {
  const total = za.companies.reduce((a, c) => a + (c.marketCap || 0), 0);
  assert.ok(Math.abs(total - za.market.totalCap) / total < 0.001);
  const sectorCount = (za.market.sectors || []).reduce((a, s) => a + s.count, 0);
  assert.equal(sectorCount, za.companies.length);
  assert.ok((za.market.sectors || []).length >= 8, `only ${(za.market.sectors || []).length} sectors`);
});

test('the index is the JSE All Share, dated, ordered and positive', () => {
  const s = za.index.series || [];
  assert.ok(s.length > 100, `index has ${s.length} points`);
  assert.ok(s.every((p) => p.c > 0));
  for (let i = 1; i < s.length; i++) assert.ok(s[i].d > s[i - 1].d);
  assert.match(za.index.date, /^\d{4}-\d{2}-\d{2}$/);
});

test('the list projection carries the fields the South Africa filters read', () => {
  const fields = FILTER_FIELDS.za;
  const sample = projectZa(za.companies[0]);
  for (const f of fields) assert.ok(f in sample, `filter field "${f}" is missing from the projection`);
  assert.equal(list.companies.length, za.companies.length);
  assert.equal(list.currency, 'ZAR');
  assert.equal(list.indexName, 'JSE All Share');
});
