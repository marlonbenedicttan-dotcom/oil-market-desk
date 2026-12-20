// Fast deployment watchdog checks. Pure evaluation so unit tests can cover outages, stale payloads
// and malformed responses without a live server. The CLI wrapper in scripts/deployment-watchdog.mjs
// fetches the three endpoints and exits non-zero when any check fails.
const HOUR = 36e5;
const DAY = 864e5;

export function evaluateDeployment({
  health,
  market,
  inventories,
  expectedVersion = '',
  now = Date.now(),
  maxMarketAgeMinutes = 15,
  maxPaperAgeDays = 7,
} = {}) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail });

  // /health ---------------------------------------------------------------
  const hUp = health && !health.error;
  add('health reachable', Boolean(hUp), hUp ? 'HTTP response parsed' : `unavailable: ${health?.error || 'no response'}`);
  add('health ok', Boolean(hUp && health.ok === true), hUp ? `ok=${health.ok}` : 'not evaluated');
  const version = hUp && typeof health.version === 'string' && /^[0-9a-f]{6,40}$/i.test(health.version) ? health.version : null;
  add('health version', Boolean(version), version ? `version ${version}` : 'missing or malformed build version');
  if (expectedVersion) {
    add('health matches expected version', version === expectedVersion, version ? `deployed ${version}, expected ${expectedVersion}` : 'no deployed version');
  }

  // /api/market -----------------------------------------------------------
  const mUp = market && !market.error;
  const benchmarks = mUp && Array.isArray(market.benchmarks) && market.benchmarks.length ? market.benchmarks : null;
  add('market response', Boolean(benchmarks), benchmarks ? `${benchmarks.length} benchmarks` : mUp ? 'benchmarks missing or empty' : `unavailable: ${market?.error || 'no response'}`);
  if (mUp) {
    const updated = Date.parse(market.updated || '');
    const ageMin = Number.isFinite(updated) ? (now - updated) / 60000 : Infinity;
    add('market freshness', Number.isFinite(ageMin) && ageMin >= -5 && ageMin <= maxMarketAgeMinutes,
      Number.isFinite(ageMin) ? `updated ${ageMin.toFixed(1)} min ago (limit ${maxMarketAgeMinutes} min)` : 'missing updated timestamp');
  }
  if (benchmarks) {
    add('market coverage', benchmarks.length >= 20, `${benchmarks.length} benchmarks (need at least 20)`);
    const paperDates = benchmarks.map((b) => b && b.paperDate).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '')).sort();
    const newest = paperDates.at(-1);
    const paperAgeDays = newest ? (now - Date.parse(newest)) / DAY : Infinity;
    add('market price date', Number.isFinite(paperAgeDays) && paperAgeDays <= maxPaperAgeDays,
      newest ? `newest paper date ${newest} (${paperAgeDays.toFixed(1)}d old; limit ${maxPaperAgeDays}d)` : 'no usable paperDate in benchmarks');
  }

  // /api/inventories ------------------------------------------------------
  const iUp = inventories && !inventories.error;
  const items = iUp && Array.isArray(inventories.items) ? inventories.items : null;
  add('inventories response', Boolean(items), items ? `${items.length} inventory rows` : iUp ? 'items missing' : `unavailable: ${inventories?.error || 'no response'}`);
  if (items) {
    const hasGas = Boolean(inventories.gas && inventories.gas.period);
    add('inventories data', items.length >= 5 && hasGas,
      `${items.length} of 5 stock series · gas storage ${hasGas ? `as of ${inventories.gas.period}` : 'missing'}`);
  }

  const failures = checks.filter((c) => !c.ok).map((c) => ({ check: c.name, detail: c.detail }));
  return { ok: failures.length === 0, checkedAt: new Date(now).toISOString(), version, checks, failures };
}

export function issueBody(report, runUrl) {
  const failed = report.failures.map((f) => `- **${f.check}:** ${f.detail}`).join('\n') || '- (none)';
  const all = report.checks.map((c) => `- ${c.ok ? 'ok' : 'FAIL'} **${c.name}:** ${c.detail}`).join('\n');
  return `Deployment watchdog failed on the live site. This issue updates in place while the problem persists and closes when the deployment is healthy again.\n\nChecked at: ${report.checkedAt}\nDeployed version: ${report.version || 'unknown'}\nRun: ${runUrl || 'n/a'}\n\n## Failed checks\n${failed}\n\n## All checks\n${all}\n`;
}
