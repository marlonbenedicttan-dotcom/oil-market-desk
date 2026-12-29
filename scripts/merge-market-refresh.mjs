// Carry forward companies that a partial market refresh omitted.
//
// A daily build reads its universe from an exchange page, a vendor list or a rate-limited crawl. When
// that source is incomplete (the HKEX report is posted in stages, Yahoo throttles a run, a statement
// page 404s once), the build writes a smaller market. The pre-publish audit correctly refuses to ship
// it — but the previous dataset stays frozen, and the workflow turns red every day.
//
// This step merges the previous committed records, detail files and chart series back into the new
// build for every code the refresh did not return. The new data for the codes it did return is kept;
// the carried codes keep their last good record and are marked `carried` until a complete build
// refreshes them. The audit then sees the same universe and can publish the fresh prices.
//
// A code the new build deliberately excluded as stale (statements older than 450 days) is not
// omission: carrying it back re-publishes a delinquent filer and fails the audit.
//
//   node scripts/merge-market-refresh.mjs au
//   node scripts/merge-market-refresh.mjs hk br
//
// Run after the build and merge-history/merge-series, before audit-market-refresh.mjs.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = (p) => join(ROOT, 'data', p);
const gitShow = (path) => {
  try {
    return JSON.parse(execFileSync('git', ['show', `HEAD:${path}`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }));
  } catch { return null; }
};
const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const writeJson = (p, v) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(v)); };

export const MARKETS = {
  au: { label: 'Australia', file: 'australia.json', details: 'australia-companies', series: 'australia-series', list: 'australia-list.json', project: 'australiaList' },
  br: { label: 'Brazil', file: 'brazil.json', details: 'brazil-companies', series: 'brazil-series', list: 'brazil-list.json', project: 'brazilList' },
  in: { label: 'India', file: 'india.json', details: 'india-companies', series: 'india-series', list: 'india-list.json', project: 'indiaList' },
  id: { label: 'Indonesia', file: 'indonesia.json', details: 'indonesia-companies', series: 'indonesia-series', list: 'indonesia-list.json', project: 'indonesiaList' },
  hk: { label: 'Hong Kong', file: 'hongkong.json', details: 'hongkong-companies', series: 'hongkong-series', list: 'hongkong-list.json', project: 'hongkongList' },
  za: { label: 'South Africa', file: 'southafrica.json', details: 'southafrica-companies', series: 'southafrica-series', list: 'southafrica-list.json', project: 'southafricaList' },
};

const staleCodeSet = (audit) => new Set(
  ((audit && audit.staleCodes) || [])
    .map((x) => (typeof x === 'string' ? x : x && (x.code || x.ticker)))
    .filter(Boolean),
);

// Split the codes missing from the new build into companies a partial source omitted (carry them)
// and companies the build itself excluded as stale (leave out).
export function carryCandidates(wasRows, nowRows, audit) {
  const have = new Set(nowRows.map((c) => c.code));
  const stale = staleCodeSet(audit);
  const absent = wasRows.filter((c) => c.code && !have.has(c.code));
  return {
    missing: absent.filter((c) => !stale.has(c.code)),
    staleSkipped: absent.filter((c) => stale.has(c.code)),
  };
}

const median = (xs) => {
  const a = xs.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : +((a[m - 1] + a[m]) / 2).toFixed(2);
};

// Recompute every aggregate the build derived from the pre-carry list. A carried row joins the
// market and the sector table after the build ran, so patching only the counts left the medians,
// the sector medians and the audit counters describing the smaller build: Indonesia's deep audit
// refused 15–16 Dec 2026 (medianRoe 5.9 vs 5.95, sector.Other.pe null vs 10.07, audit.pe 613 vs
// 614, BUAT.ttmAgeDays 348 vs 350) and the market stayed frozen. Same median and shape the builds
// use; only keys the file already has are touched, so markets without the field are unaffected.
//
// Brazil appends its BDR lens to `companies` before this step (merge-brazil-bdrs.mjs), and the BDR
// caps are global company caps kept outside the domestic market. The domestic totals, sector table
// and audit counters must exclude those rows or the Brazil audit refuses a valid carry (29 Dec 2026).
export function recomputeCarryAggregates(now, nowRows) {
  const baseCcy = now.currency || 'USD';
  const sessionEnd = now.session || nowRows.map((c) => c.priceDate).filter(Boolean).sort().pop() || null;
  for (const c of nowRows) {
    if (!c.carried) continue;
    const r = c.reports || {};
    const end = r.ttmEnd || r.latestEnd || (r.annual && r.annual.length ? r.annual[r.annual.length - 1].end : null);
    if (end && sessionEnd) {
      c.ttmAgeDays = Math.round((Date.parse(sessionEnd) - Date.parse(end)) / 864e5);
      c.ttmStale = c.ttmAgeDays > 365;
    }
  }
  const bdrLens = Boolean((now.market && typeof now.market.bdrs === 'number') || nowRows.some((c) => c.bdr));
  const domestic = bdrLens ? nowRows.filter((c) => !c.bdr) : nowRows;
  const bdr = bdrLens ? nowRows.filter((c) => c.bdr) : [];
  const primaryCount = domestic.filter((c) => !c.foreignSecondary).length;
  const secondaryCount = domestic.filter((c) => c.foreignSecondary).length;
  now.companies = nowRows;

  if (now.market) {
    const m = now.market;
    const has = (k) => k in m;
    if (typeof m.companies === 'number') m.companies = domestic.length;
    // The audit checks these against the rows. They were left at the pre-carry counts, so a valid
    // carry made the market summary describe a smaller universe than the file.
    if (has('primary') || !bdrLens) m.primary = primaryCount;
    if (has('secondary') || !bdrLens) m.secondary = secondaryCount;
    m.listed = nowRows.length;
    if (bdrLens) {
      if (has('bdrs')) m.bdrs = bdr.length;
      if (has('bdrCap')) m.bdrCap = bdr.reduce((a, c) => a + (c.marketCap || 0), 0);
      for (const [key, flag] of [
        ['bdrNoRecentTrading', 'noRecentTrading'], ['bdrShortHistory', 'shortHistory'],
        ['bdrTtmStale', 'ttmStale'], ['bdrThinTrading', 'thinTrading'],
        ['bdrFinancial', 'financial'], ['bdrBankLike', 'bankLike'],
      ]) if (has(key)) m[key] = bdr.filter((c) => c[flag]).length;
      for (const [key, field] of [['bdrPe', 'pe'], ['bdrPb', 'pb'], ['bdrRoe', 'roe'], ['bdrYield', 'dividendYield']]) {
        if (has(key)) m[key] = median(bdr.map((c) => c[field]));
      }
    }
  }

  if (now.market) {
    const m = now.market;
    const has = (k) => k in m;
    if (has('totalCap')) m.totalCap = domestic.reduce((a, c) => a + (c.marketCap || 0), 0);
    if (has('medianPe')) m.medianPe = median(domestic.map((c) => c.pe));
    if (has('medianPb')) m.medianPb = median(domestic.map((c) => c.pb));
    if (has('medianRoe')) m.medianRoe = median(domestic.map((c) => c.roe));
    if (has('medianYield')) m.medianYield = median(domestic.map((c) => c.dividendYield));
    if (has('belowBook')) m.belowBook = domestic.filter((c) => c.pb != null && c.pb < 1).length;
    if (has('upYtd')) m.upYtd = domestic.filter((c) => (c.chgYtd || 0) > 0).length;
    if (has('advancing')) m.advancing = domestic.filter((c) => (c.chg1d || 0) > 0).length;
    if (has('declining')) m.declining = domestic.filter((c) => (c.chg1d || 0) < 0).length;
    if (has('foreignReporters')) m.foreignReporters = domestic.filter((c) => (c.reportCurrency || baseCcy) !== baseCcy).length;
    if (has('financials')) m.financials = domestic.filter((c) => c.financial).length;
    if (has('bankLike')) m.bankLike = domestic.filter((c) => c.bankLike).length;
    if (Array.isArray(m.sectors)) {
      const by = new Map();
      for (const c of domestic) { const n = c.sector || 'Other'; if (!by.has(n)) by.set(n, []); by.get(n).push(c); }
      m.sectors = [...by.entries()].map(([name, list]) => ({
        name, count: list.length,
        cap: list.reduce((a, c) => a + (c.marketCap || 0), 0),
        pe: median(list.map((c) => c.pe)), pb: median(list.map((c) => c.pb)),
        roe: median(list.map((c) => c.roe)), yield: median(list.map((c) => c.dividendYield)),
        chgYtd: median(list.map((c) => c.chgYtd)),
      })).sort((a, b) => b.cap - a.cap);
    }
  }

  if (now.audit) {
    const a = now.audit;
    const set = (k, v) => { if (k in a) a[k] = v; };
    a.companies = nowRows.length;
    a.withStatements = domestic.length;
    // Carried companies were not in the exchange lines this run, so they are exactly the "extras"
    // the coverage test allows (`withStatements <= considered + extraBuilt`). Leaving extraBuilt at
    // the build's value made a valid carry fail the HK data test on 28 Nov 2026, deferring every
    // refresh since: the market shrank on a partial HKEX report, the carry restored it, and the
    // counter still described the small build.
    a.extraBuilt = Math.max(a.extraBuilt || 0, domestic.length - (a.considered || 0));
    a.carried = nowRows.filter((c) => c.carried).length;
    a.primaryCount = primaryCount;
    a.secondaryCount = secondaryCount;
    a.secondary = nowRows.filter((c) => c.foreignSecondary)
      .map((c) => ({ code: c.code, exchange: c.secondaryExchange, source: c.secondarySource }));
    if (bdrLens) {
      if ('domesticCompanies' in a) a.domesticCompanies = domestic.length;
      if ('bdrCompanies' in a) a.bdrCompanies = bdr.length;
      if ('includedBdrs' in a) a.includedBdrs = bdr.length;
    }
    set('pe', domestic.filter((c) => c.pe != null).length);
    set('pb', domestic.filter((c) => c.pb != null).length);
    set('roe', domestic.filter((c) => c.roe != null).length);
    set('dividendYield', domestic.filter((c) => c.dividendYield != null).length);
    set('netProfitTTM', domestic.filter((c) => c.netIncomeTTM != null).length);
    set('shortHistory', domestic.filter((c) => c.shortHistory).length);
    set('noRecentTrading', domestic.filter((c) => c.noRecentTrading).length);
    set('ttmStale', domestic.filter((c) => c.ttmStale).length);
    set('thinTrading', domestic.filter((c) => c.thinTrading).length);
    set('financials', domestic.filter((c) => c.financial).length);
    set('bankLike', domestic.filter((c) => c.bankLike).length);
    set('foreignReporters', domestic.filter((c) => (c.reportCurrency || baseCcy) !== baseCcy).length);
    set('currentShares', domestic.filter((c) => c.sharesCurrent > 0).length);
    for (const [listKey, flag] of [['shortHistoryCodes', 'shortHistory'], ['noRecentTradingCodes', 'noRecentTrading'], ['ttmStaleCodes', 'ttmStale'], ['thinTradingCodes', 'thinTrading']]) {
      if (Array.isArray(a[listKey])) a[listKey] = domestic.filter((c) => c[flag]).map((c) => c.code);
    }
  }
  return nowRows;
}

async function main() {
  const ids = process.argv.slice(2).filter((x) => !x.startsWith('-'));
  if (!ids.length || ids.some((id) => !MARKETS[id])) {
    console.error(`usage: node scripts/merge-market-refresh.mjs ${Object.keys(MARKETS).join('|')}`);
    process.exit(2);
  }

  const today = new Date().toISOString().slice(0, 10);
  for (const id of ids) {
    const spec = MARKETS[id];
    const now = readJson(DATA(spec.file));
    const before = gitShow(`data/${spec.file}`);
    if (!now || !before) { console.log(`${spec.label}: no current/previous market file — skip`); continue; }
    let nowRows = Array.isArray(now.companies) ? now.companies : [];
    const wasRows = Array.isArray(before.companies) ? before.companies : [];
    const { missing, staleSkipped } = carryCandidates(wasRows, nowRows, now.audit);
    if (staleSkipped.length) {
      console.log(`${spec.label}: ${staleSkipped.length} stale-excluded compan${staleSkipped.length === 1 ? 'y' : 'ies'} left out of the carry (${staleSkipped.map((c) => c.code).join(' ')})`);
    }
    if (!missing.length) { console.log(`${spec.label}: no carryable companies missing (${nowRows.length})`); continue; }
    // A refresh with at least as many companies is not partial: the missing codes were replaced by new
    // listings or delisted. Carrying them anyway adds stale rows after the build, and the market totals,
    // sector table and audit counters no longer describe the same set. Only carry when the source
    // actually shrank — the case this step exists for.
    if (nowRows.length >= wasRows.length) {
      console.log(`${spec.label}: ${missing.length} code(s) missing but the refresh is not smaller (${nowRows.length} vs ${wasRows.length}) — not carrying stale codes`);
      continue;
    }

    // Records: keep the last good company record. It is internally consistent (price, date, cap, ratios).
    for (const c of missing) nowRows.push({ ...c, carried: true, carriedAt: today });
    // A carried record still carries yesterday's USD cap and ratios. Re-run the shared engine on the
    // carried rows only, at the current FX snapshot. Re-deriving the fresh rows would overwrite the
    // build's TTM choices (two half-years versus a vendor trailing column) and fail their data tests.
    const carried = nowRows.filter((c) => c.carried);
    if (carried.length) {
      const { deriveListing } = await import('./derive-listing.mjs');
      const base = now.currency || nowRows.find((c) => c.currency)?.currency || 'ZAR';
      const inputs = carried.map((c) => ({
        ...c,
        ttm: c.reports?.ttm,
        latest: c.reports?.latest,
        annual: c.reports?.annual,
        quarters: c.reports?.quarters ?? c.quarters,
      }));
      const derived = new Map(deriveListing({ companies: inputs, fx: now.fx, baseCurrency: base }).map((c) => [c.code, c]));
      nowRows = nowRows.map((c) => (c.carried ? (derived.get(c.code) || c) : c));
      // The engine computes a raw margin and FCF for every reporter. The build withholds those fields
      // for banks and financials afterwards; re-deriving must apply the same policy or the audit sees a
      // bank carrying an operating margin and a financial carrying free cash flow.
      for (const c of nowRows) {
        if (!c.carried) continue;
        if (c.bankLike) c.opMargin = null;
        if (c.financial) {
          c.fcf = null;
          c.fcfYield = null;
          c.fcfMargin = null;
          c.cashConversion = null;
        }
        if (c.roe != null && Math.abs(c.roe) > 500) c.roe = null;
      }
    }
    nowRows = recomputeCarryAggregates(now, nowRows);

    writeJson(DATA(spec.file), now);

    // Detail pages: the builder deletes the directory before writing, so restore the omitted codes.
    let restored = 0;
    for (const c of missing) {
      const rel = `data/${spec.details}/${c.code}.json`;
      const target = DATA(`${spec.details}/${c.code}.json`);
      if (existsSync(target)) continue;
      try {
        const text = execFileSync('git', ['show', `HEAD:${rel}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, text);
        restored++;
      } catch { /* the previous build had no detail file for this code */ }
    }

    // Charts: the builder overwrites each bucket with the codes it fetched. Copy the omitted codes back
    // from the same bucket in HEAD so their company page still draws its history.
    const bucketDir = DATA(spec.series);
    let series = 0;
    try {
      const files = new Set(execFileSync('git', ['ls-tree', '-r', '--name-only', `HEAD:data/${spec.series}`], { encoding: 'utf8' }).split('\n').filter(Boolean).map((p) => p.split('/').pop()));
      for (const f of files) {
        const old = gitShow(`data/${spec.series}/${f}`);
        if (!old) continue;
        const cur = readJson(join(bucketDir, f)) || { daily: {}, weekly: {} };
        cur.daily = cur.daily || {}; cur.weekly = cur.weekly || {};
        let changed = false;
        for (const code of missing.map((c) => c.code)) {
          if (old.daily && old.daily[code] && !cur.daily[code]) { cur.daily[code] = old.daily[code]; changed = true; }
          if (old.weekly && old.weekly[code] && !cur.weekly[code]) { cur.weekly[code] = old.weekly[code]; changed = true; }
        }
        if (changed) { writeJson(join(bucketDir, f), cur); series++; }
      }
    } catch { /* no committed series directory */ }

    // Rebuild the list projection and chart index so the restored codes are visible everywhere.
    try {
      const mod = await import('../src/project.js');
      const list = mod[spec.project](readJson(DATA(spec.file)));
      writeJson(DATA(spec.list), list);
    } catch (e) { console.log(`  ${spec.label} list rebuild: ${e.message}`); }
    try { execFileSync(process.execPath, [join(ROOT, 'scripts', 'build-chart-store.mjs'), id], { stdio: 'inherit' }); }
    catch (e) { console.log(`  ${spec.label} chart store: ${e.message}`); }

    console.log(`${spec.label}: carried ${missing.length} compan${missing.length === 1 ? 'y' : 'ies'} missing from the refresh · restored ${restored} detail files · ${series} series buckets`);
    if (missing.length <= 8) console.log(`  ${missing.map((c) => c.code).join(' ')}`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
