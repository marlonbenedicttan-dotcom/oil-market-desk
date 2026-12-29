import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryCandidates, recomputeCarryAggregates } from '../scripts/merge-market-refresh.mjs';

test('stale-excluded companies are not carried back into the market', () => {
  const was = [{ code: 'KEEP' }, { code: 'GPAR3' }, { code: 'AGXY3' }];
  const now = [{ code: 'KEEP' }];
  const audit = { staleCodes: [{ code: 'GPAR3', end: '2025-09-30' }, { code: 'AGXY3', end: '2025-09-30' }] };
  const { missing, staleSkipped } = carryCandidates(was, now, audit);
  assert.deepEqual(missing, []);
  assert.deepEqual(staleSkipped.map((c) => c.code), ['GPAR3', 'AGXY3']);
});

test('a valid carry still works when the code is not stale-excluded', () => {
  const was = [{ code: 'A' }, { code: 'B' }];
  const now = [{ code: 'A' }];
  const { missing, staleSkipped } = carryCandidates(was, now, { staleCodes: [{ code: 'X' }] });
  assert.deepEqual(missing.map((c) => c.code), ['B']);
  assert.deepEqual(staleSkipped, []);
});

test('carried domestic rows update Brazil totals without folding in the BDR lens', () => {
  const now = {
    currency: 'BRL',
    fx: { rate: 5 },
    session: '2026-12-28',
    market: {
      companies: 2,
      totalCap: 300,
      medianPe: 10,
      medianPb: 1,
      medianRoe: 10,
      medianYield: 2,
      belowBook: 0,
      upYtd: 2,
      advancing: 2,
      declining: 0,
      foreignReporters: 0,
      financials: 0,
      bankLike: 0,
      sectors: [{ name: 'Energy', count: 2, cap: 300, pe: 10, pb: 1, roe: 10, yield: 2, chgYtd: 5 }],
      bdrs: 1,
      bdrCap: 1000,
      bdrGroups: { brazil: 1 },
      bdrPe: 20,
      bdrPb: 2,
      bdrRoe: 15,
      bdrYield: 1,
      bdrNoRecentTrading: 0,
      bdrShortHistory: 0,
      bdrTtmStale: 0,
      bdrThinTrading: 0,
      bdrFinancial: 0,
      bdrBankLike: 0,
      listed: 3,
    },
    audit: {
      companies: 3,
      domesticCompanies: 2,
      bdrCompanies: 1,
      includedBdrs: 1,
      withStatements: 2,
      pe: 2,
      pb: 2,
      roe: 2,
      dividendYield: 2,
      netProfitTTM: 2,
      currentShares: 2,
      financials: 0,
      bankLike: 0,
      foreignReporters: 0,
      noRecentTrading: 0,
      shortHistory: 0,
      ttmStale: 0,
      thinTrading: 0,
      considered: 2,
      staleCodes: [],
    },
  };
  const domestic = [
    { code: 'PETR4', sector: 'Energy', marketCap: 100, pe: 5, pb: 1, roe: 10, dividendYield: 2, chgYtd: 3, priceDate: '2026-12-28' },
    { code: 'VALE3', sector: 'Materials', marketCap: 200, pe: 15, pb: 1, roe: 10, dividendYield: 2, chgYtd: 7, priceDate: '2026-12-28' },
    { code: 'GPAR3', sector: 'Energy', marketCap: 50, pe: 8, pb: 1, roe: 5, dividendYield: 1, chgYtd: 1, priceDate: '2026-12-23', carried: true },
  ];
  const bdr = [
    { code: 'ROXO34', bdr: true, sector: 'Financials', marketCap: 1000, pe: 20, pb: 2, roe: 15, dividendYield: 1, priceDate: '2026-12-23' },
  ];
  const rows = [...domestic, ...bdr];
  recomputeCarryAggregates(now, rows);
  assert.equal(now.market.companies, 3);
  assert.equal(now.market.totalCap, 350);
  assert.equal(now.market.listed, 4);
  assert.equal(now.market.bdrs, 1);
  assert.equal(now.market.bdrCap, 1000);
  assert.equal(now.market.sectors.reduce((a, s) => a + s.count, 0), 3);
  assert.equal(now.market.sectors.reduce((a, s) => a + s.cap, 0), 350);
  assert.equal(now.audit.companies, 4);
  assert.equal(now.audit.withStatements, 3);
  assert.equal(now.audit.domesticCompanies, 3);
  assert.equal(now.audit.bdrCompanies, 1);
  assert.equal(now.audit.pe, 3);
});
