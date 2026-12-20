// Guard the scheduled pipeline against a silent edit.
//
// More than one agent works in this repo, and the daily workflows are edited often. A step deleted by
// a rewrite does not fail anything: the job stays green while the history stops accumulating. These
// assertions are cheap and they fail loudly if one disappears.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const wf = (f) => readFileSync(join(ROOT, '.github', 'workflows', f), 'utf8');

test('every workflow has only valid top-level keys (catches unindented block-scalar text)', () => {
  const allowed = /^(name|run-name|on|permissions|env|defaults|concurrency|jobs):/;
  for (const file of readdirSync(join(ROOT, '.github', 'workflows')).filter((f) => f.endsWith('.yml'))) {
    const lines = wf(file).split('\n');
    lines.forEach((line, i) => {
      if (!line || /^\s/.test(line) || line.startsWith('#')) return;
      assert.match(line, allowed, `${file}:${i + 1} starts at column 0 with non-top-level text: ${line.slice(0, 60)}`);
    });
  }
});

test('the deployment watchdog runs every 30 minutes and updates one durable issue', () => {
  const y = wf('deployment-watchdog.yml');
  assert.match(y, /cron: '7,37 \* \* \* \*'/);
  assert.match(y, /scripts\/deployment-watchdog\.mjs/);
  assert.match(y, /--state open --search "Deployment watchdog failed in:title"/);
  assert.match(y, /gh issue edit "\$num"[^\n]*--body-file/);
  assert.match(y, /gh issue create[^\n]*--title "Deployment watchdog failed"[^\n]*--body-file/);
  assert.match(y, /gh issue close "\$n"/);
  assert.match(y, /actions\/upload-artifact@[0-9a-f]{40}/);
});

test('watchdogs can route alerts to email or webhook when secrets are configured', () => {
  for (const f of ['deployment-watchdog.yml', 'data-freshness.yml']) {
    const y = wf(f);
    assert.match(y, /scripts\/notify-alert\.mjs/, `${f} never delivers external alerts`);
    assert.match(y, /ALERT_WEBHOOK_URL: \$\{\{ secrets\.ALERT_WEBHOOK_URL \}\}/, `${f} missing webhook secret wiring`);
    assert.match(y, /RESEND_API_KEY: \$\{\{ secrets\.RESEND_API_KEY \}\}/, `${f} missing Resend secret wiring`);
    assert.match(y, /DIGEST_TO: \$\{\{ secrets\.DIGEST_TO \}\}/, `${f} missing alert recipient wiring`);
  }
});

test('audit-only ledger commits do not trigger a Render deploy', () => {
  const r = readFileSync(join(ROOT, 'render.yaml'), 'utf8');
  assert.match(r, /"data\/refresh-ledger\.json"/);
  assert.match(r, /"data\/refresh-queue\.json"/);
});

test('every market workflow still keeps the history it accumulates', () => {
  const cd = wf('companies-daily.yml');
  assert.match(cd, /merge-history\.mjs us/, 'companies-daily no longer keeps US quarters');
  assert.match(wf('companies-weekly.yml'), /merge-history\.mjs us/, 'companies-weekly no longer keeps US quarters');
  assert.match(cd, /merge-series\.mjs us\b/, 'companies-daily no longer keeps US sessions');
  assert.doesNotMatch(cd, /merge-history\.mjs kr|merge-series\.mjs us kr/, 'companies-daily should not own Korea history');
  assert.match(wf('japan-daily.yml'), /merge-history\.mjs jp/, 'japan-daily no longer keeps Japanese periods');
  assert.match(wf('japan-daily.yml'), /merge-series\.mjs jp/, 'japan-daily no longer keeps Japanese sessions');

  for (const [file, id] of [['japan-daily.yml', 'jp'], ['taiwan-daily.yml', 'tw'], ['hongkong-daily.yml', 'hk'], ['australia-daily.yml', 'au'], ['india-daily.yml', 'in'], ['indonesia-daily.yml', 'id'], ['brazil-daily.yml', 'br'], ['south-africa-daily.yml', 'za'], ['korea-daily.yml', 'kr']]) {
    const y = wf(file);
    assert.match(y, new RegExp(`merge-history\\.mjs ${id}`), `${file} no longer keeps filed periods`);
    assert.match(y, new RegExp(`merge-series\\.mjs ${id}`), `${file} no longer keeps traded sessions`);
  }
});

test('the all-markets audit covers Indonesia, Brazil and South Africa deep, and every market', () => {
  const a = readFileSync(join(ROOT, 'scripts', 'audit-all-markets.mjs'), 'utf8');
  for (const script of ['audit-taiwan.mjs', 'audit-hongkong.mjs', 'audit-australia.mjs', 'audit-india.mjs', 'audit-indonesia.mjs', 'audit-indonesia-deep.mjs', 'audit-brazil.mjs', 'audit-brazil-deep.mjs', 'audit-southafrica.mjs', 'audit-southafrica-deep.mjs', 'audit-markets.mjs', 'audit-off-index.mjs', 'check-freshness.mjs']) {
    assert.ok(a.includes(script), `all-markets audit is missing ${script}`);
  }
  assert.match(wf('markets-audit-daily.yml'), /audit:all|audit-all-markets/, 'the scheduled all-markets audit lost its command');
});

test('the new-listing profile fetchers are still wired and capped', () => {
  assert.match(wf('japan-daily.yml'), /fetch-japan-profiles\.mjs --limit=25/, 'Japan new listings would never get a profile');
  assert.match(wf('korea-daily.yml'), /fetch-korea-descriptions\.mjs --only-missing --limit=25/, 'Korea new listings would never get a description');
});

test('both daily workflows refresh and audit the off-index names', () => {
  for (const file of ['companies-daily.yml', 'filings-watch.yml']) {
    const y = wf(file);
    assert.match(y, /refresh-off-index\.mjs/, `${file} no longer refreshes the off-index names`);
    assert.match(y, /audit-off-index\.mjs/, `${file} no longer audits the off-index names`);
  }
});

test('every market workflow still audits before it commits', () => {
  const audit = {
    'companies-daily.yml': /audit-markets\.mjs/,
    'japan-daily.yml': /audit-markets\.mjs|audit-calculations\.mjs/,
    'taiwan-daily.yml': /audit-taiwan\.mjs/,
    'hongkong-daily.yml': /audit:hongkong|audit-hongkong\.mjs/,
    'australia-daily.yml': /audit:australia|audit-australia\.mjs/,
    'india-daily.yml': /audit:india|audit-india\.mjs/,
    'indonesia-daily.yml': /audit:indonesia|audit-indonesia\.mjs/,
    'brazil-daily.yml': /audit:brazil|audit-brazil\.mjs/,
    'south-africa-daily.yml': /audit:southafrica|audit-southafrica\.mjs/,
  };
  for (const [file, re] of Object.entries(audit)) assert.match(wf(file), re, `${file} lost its audit`);
});

test('every market that publishes prices runs the price guard before it commits', () => {
  // The guard is what notices a partial price fetch (companies present, quotes on an older session).
  for (const file of ['australia-daily.yml', 'hongkong-daily.yml', 'india-daily.yml', 'indonesia-daily.yml', 'brazil-daily.yml', 'south-africa-daily.yml']) {
    assert.match(wf(file), /audit-market-refresh\.mjs/, `${file} no longer runs the refresh guard`);
  }
});

test('every Yahoo price build records the bar date, not only the close date', () => {
  // Without priceBar a source that has not published a close is indistinguishable from a fetch we
  // dropped, which is what made a quarter of the ASX look stale every day.
  for (const f of ['build-australia', 'build-hongkong', 'build-india', 'build-brazil', 'build-indonesia', 'build-southafrica']) {
    const src = readFileSync(join(ROOT, 'scripts', `${f}.mjs`), 'utf8');
    assert.match(src, /c\.priceBar = /, `${f} no longer records priceBar`);
    assert.match(src, /lastBar/, `${f} no longer caches the newest bar`);
  }
});

test('Hong Kong retries the quotation report later in the day', () => {
  // A short HKEX page makes the build refuse to publish, and the exchange replaces it hours later.
  const y = wf('hongkong-daily.yml');
  assert.match(y, /cron: '10 12 \* \* 1-5'/, 'the evening HKEX run is gone');
  assert.match(y, /cron: '10 16 \* \* 1-5'/, 'the later retry of the HKEX report is gone');
});

test('the Brazil commit stages every artifact the build writes', () => {
  // A hand-kept list dropped brazil-bdr-data.json and brazil-themes.json; the dirty tree then made
  // `git pull --rebase` refuse, so the job failed on every single run.
  const y = wf('brazil-daily.yml');
  assert.match(y, /git add data\/brazil\*/, 'Brazil went back to a hand-kept add list');
  assert.match(y, /brazil-bdr-data\.json|data\/brazil\*/, 'the BDR artifact is not staged');
  assert.match(y, /brazil-themes\.json|data\/brazil\*/, 'the themes artifact is not staged');
});

test('every market carries forward companies a partial source omitted', () => {
  // Hong Kong, India, Indonesia, Brazil and South Africa do it after the build, before the guard.
  for (const [file, id] of [['hongkong-daily.yml', 'hk'], ['india-daily.yml', 'in'], ['indonesia-daily.yml', 'id'], ['brazil-daily.yml', 'br'], ['south-africa-daily.yml', 'za']]) {
    assert.match(wf(file), new RegExp(`merge-market-refresh\\.mjs ${id}`), `${file} would publish a shrunken market`);
  }
  // Australia carries inside the build, before the totals and list are computed: a post-build append
  // made the market cap and chart series disagree and failed the full audit.
  assert.match(readFileSync(join(ROOT, 'scripts', 'build-australia.mjs'), 'utf8'), /carried forward from the previous dataset/,
    'Australia lost its in-build carry');
  assert.doesNotMatch(wf('australia-daily.yml'), /merge-market-refresh\.mjs au/,
    'Australia reintroduced a post-build append');
});

test('Render runs native Node and waits for the checks before deploying', () => {
  const r = readFileSync(join(ROOT, 'render.yaml'), 'utf8');
  assert.match(r, /^\s*runtime: node$/m, 'Render is not on the native Node runtime');
  assert.match(r, /^\s*startCommand: "node server\.js"$/m, 'Render lost its start command');
  assert.match(r, /^\s*autoDeployTrigger: checksPass$/m, 'Render would deploy a commit whose tests failed');
  assert.doesNotMatch(r, /env:\s*docker/, 'Render still builds the Docker image');
});

test('checkout does not preload a repo script before the repo exists', () => {
  for (const f of ['companies-daily.yml', 'companies-weekly.yml', 'korea-daily.yml']) {
    const y = wf(f);
    assert.match(y, /actions\/checkout@[0-9a-f]{40}(?: # v5)?[\s\S]{0,300}?NODE_OPTIONS: ''/, `${f} would fail in checkout with ERR_MODULE_NOT_FOUND`);
  }
});


test('API tests are advisory and outside the data gate', () => {
  const t = wf('test.yml');
  assert.match(t, /npm run test:api\s*\n\s*continue-on-error: true/,
    'a slow API test can block the test workflow');
});

test('the Korea list artifact is rebuilt after the history merge', () => {
  const k = wf('korea-daily.yml');
  assert.match(k, /Keep every filed period[\s\S]*Rebuild the compact Korea list after the merge/,
    'korea-daily would publish a korea-list.json that predates the merged growth fields');
});

test('Korea owns its own workflow and is staged out of US publication', () => {
  const k = wf('korea-daily.yml');
  assert.match(k, /group: korea-daily/, 'korea-daily lost its dedicated concurrency group');
  assert.match(k, /git add [^\n]*data\/korea\.json[^\n]*data\/charts\/kr\.ndjson/, 'korea-daily does not stage its own artifacts');
  for (const f of ['companies-daily.yml', 'companies-weekly.yml']) {
    assert.doesNotMatch(wf(f), /DART_API_KEY|scripts\/(?:refresh|build)-korea|scripts\/attach-korea-descriptions|data\/korea\.json|data\/korea-companies|data\/charts\/kr/,
      `${f} still touches Korean data or DART`);
  }
});

test('the public repo is scanned for pasted keys before tests', () => {
  assert.match(wf('test.yml'), /npm run check:secrets/, 'the test workflow no longer scans tracked files for secrets');
});

test('a DART outage cannot fail the Korea workflow', () => {
  const k = wf('korea-daily.yml');
  assert.match(k, /- name: Korea \(DART, optional\)\n\s+continue-on-error: true/, 'korea-daily would fail the whole run on a DART timeout');
  for (const f of ['companies-daily.yml', 'companies-weekly.yml']) {
    assert.doesNotMatch(wf(f), /DART_API_KEY|Korean \(DART/, `${f} still contains an inline Korea pass`);
  }
});

test('data failures defer while code failures block', () => {
  // The guarantee is deliberate and must survive workflow edits: a source/data problem keeps the
  // previous dataset and exits green; only code tests (and real infrastructure failures) go red.
  const refreshes = [
    'australia-daily.yml', 'brazil-daily.yml', 'companies-daily.yml', 'companies-weekly.yml',
    'filings-watch.yml', 'hongkong-daily.yml', 'india-daily.yml', 'indonesia-daily.yml',
    'japan-daily.yml', 'korea-daily.yml', 'macro-snapshot.yml', 'south-africa-daily.yml', 'taiwan-daily.yml',
  ];
  for (const file of refreshes) {
    assert.match(wf(file), /if ! npm run test:data; then[\s\S]{0,400}git checkout -- data\/[\s\S]{0,200}exit 0/,
      `${file} would turn a data-test failure into a red run`);
  }
  const t = wf('test.yml');
  assert.match(t, /npm run test:code/, 'code tests are no longer blocking');
  assert.match(t, /npm run test:data\s*\n\s*continue-on-error: true/, 'data tests are no longer advisory');
  assert.match(wf('data-freshness.yml'), /continue-on-error: true/, 'the freshness monitor can fail the run');
  assert.match(wf('markets-audit-daily.yml'), /continue-on-error: true/, 'the all-markets monitor can fail the run');
});

test('the all-markets job writes the per-company freshness ledger', () => {
  const y = wf('markets-audit-daily.yml');
  assert.match(y, /ledger:refresh/, 'the freshness ledger is no longer built');
  assert.match(y, /data\/refresh-ledger\.json/, 'the ledger is not committed');
  assert.match(y, /data\/refresh-queue\.json/, 'the repair queue is not committed');
  assert.match(y, /audit:charts/, 'the company chart audit is no longer built');
  assert.match(y, /data\/audit-company-charts\.json/, 'the chart audit report is not committed');
});

test('Japan refreshes its flows, calendar and dividend ladder', () => {
  assert.match(wf('japan-daily.yml'), /build-japan-flows\.mjs/, 'the Japan flow/calendar step is missing');
  assert.match(readFileSync(join(ROOT, 'package.json'), 'utf8'), /build-japan-flows\.mjs/, 'npm run build:japan no longer includes the extra Japan pass');
});
test('the global search index is rebuilt and committed after the market refreshes', () => {
  const y = wf('search-index-daily.yml');
  assert.match(y, /build-search-index\.mjs/, 'the search index build is missing');
  assert.match(y, /tests\/search\.test\.js/, 'the ranking tests are missing');
  assert.match(y, /tests\/search-index\.test\.js/, 'the built-index tests are missing');
  assert.match(y, /data\/search-index\.json/, 'the search index is not committed');
  assert.match(y, /data\/market-index\.json/, 'the country index series are not committed');
  assert.match(y, /data\/search-quick\.json/, 'the local-first search index is not committed');
  assert.match(y, /contents:\s*write/, 'the workflow cannot commit');
});
