// The listing ratio engine — the parts the daily builds rely on being stable across merges.
//
// The band is a FIVE-year P/E band. The vendor page holds five years, but `merge-history` appends
// older filed years after the build, so the engine must keep taking the most recent five: otherwise
// the stored band (computed at build time) and the deep audit's re-derivation disagree as soon as a
// sixth year is kept. South Africa deferred every refresh for eleven days on exactly this (28 Nov
// 2026: PPH 5 vs 6, SAP max 46.41 vs 132.28).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveListing } from '../scripts/derive-listing.mjs';

const company = (annual) => ({
  code: 'TEST', ticker: 'TEST', name: 'Test Co',
  price: 10, shares: 1e9, marketCap: 1e10,
  reportCurrency: 'ZAR',
  ttm: { netIncome: 1e9 },                    // P/E 10 on a 1e10 cap
  yearEnd: Object.fromEntries(annual.map((r) => [r.end.slice(0, 4), 10])),
  annual,
});

const years = (from, to) => {
  const rows = [];
  for (let y = from; y <= to; y++) rows.push({ end: `${y}-12-31`, eps: 1 });
  return rows;
};

test('the P/E band is the most recent five years plus today', () => {
  const [c] = deriveListing({ companies: [company(years(2021, 2025))], fx: null, baseCurrency: 'ZAR' });
  // Five annual points at P/E 10, plus the current P/E 10.
  assert.equal(c.bands.pe.n, 6);
});

test('appending older filed years does not widen the band', () => {
  // merge-history prepends 2020 (and could keep going); the published band must not grow with it.
  const [c] = deriveListing({ companies: [company(years(2020, 2025))], fx: null, baseCurrency: 'ZAR' });
  assert.equal(c.bands.pe.n, 6, 'still five years + today, not six years + today');

  const [d] = deriveListing({ companies: [company(years(2018, 2025))], fx: null, baseCurrency: 'ZAR' });
  assert.equal(d.bands.pe.n, 6, 'eight stored years still publish a five-year band');
});

test('an older year cannot change the band maximum', () => {
  // A tiny EPS in a kept-but-old year produced a 132× P/E that the build never published.
  const rows = years(2020, 2025);
  rows[0].eps = 0.01;                          // 2020: 10 / 0.01 = 1000, filtered by the 500 cap
  const [c] = deriveListing({ companies: [company(rows)], fx: null, baseCurrency: 'ZAR' });
  assert.ok(c.bands.pe.max <= 10, `max ${c.bands.pe.max} must come from the five-year window`);
});
