// A deferred refresh exits green for one missed session and must go red once the published dataset is
// past its cadence — three markets sat 2 weeks behind while every run was green. These tests pin the
// guard's two verdicts (retry vs outage) and that a workflow which forgets to pass a dataset cannot
// turn every deferral red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(here, '..', 'scripts', 'defer-guard.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'defer-guard-'));
const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const write = (name, updated) => {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, JSON.stringify(updated === undefined ? { companies: [] } : { updated }));
  return f;
};
const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

test('a first deferral with published data still inside its cadence stays green', () => {
  const f = write('fresh.json', hoursAgo(20));
  const r = run(`${f}:60`);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /still a retry/);
});

test('a deferral with published data past its cadence fails the run', () => {
  const f = write('stale.json', hoursAgo(72));
  const r = run(`${f}:60`);
  assert.equal(r.status, 1, 'must exit non-zero so the workflow goes red');
  assert.match(r.stdout, /::error::/);
  assert.match(r.stdout, /now stale, not merely late/);
});

test('every dataset passed is checked, not just the first', () => {
  const fresh = write('a.json', hoursAgo(10));
  const stale = write('b.json', hoursAgo(80));
  assert.equal(run(`${fresh}:48`, `${stale}:60`).status, 1, 'the second dataset is stale');
  assert.equal(run(`${stale}:60`, `${fresh}:48`).status, 1, 'the first dataset is stale');
  assert.equal(run(`${fresh}:48`, `${fresh}:60`).status, 0);
});

test('missing or undated data counts as stale, never as fresh', () => {
  const missing = path.join(tmp, 'nope.json');
  assert.equal(run(`${missing}:60`).status, 1);
  const undated = write('undated.json', undefined);
  assert.equal(run(`${undated}:60`).status, 1);
});

test('no dataset given is a warning, not a red run', () => {
  const r = run();
  assert.equal(r.status, 0);
  assert.match(r.stdout, /nothing to check/);
});

test('every daily workflow that can defer carries a guard and a dataset spec', () => {
  const wf = path.join(here, '..', '.github', 'workflows');
  const deferrers = ['australia-daily', 'brazil-daily', 'companies-daily', 'companies-weekly', 'filings-watch',
    'hongkong-daily', 'india-daily', 'indonesia-daily', 'japan-daily', 'south-africa-daily', 'taiwan-daily'];
  for (const name of deferrers) {
    const s = fs.readFileSync(path.join(wf, `${name}.yml`), 'utf8');
    assert.match(s, /DEFER_GUARD:\s*"data\/[a-z-]+\.json:\d+/, `${name}: job has no DEFER_GUARD spec`);
    // Each inline deferral branch calls the guard right after the revert; ci-audit.sh reads the env.
    const reverts = s.match(/git checkout -- data\/ \|\| true\n[ \t]*(\/\/[^\n]*\n[ \t]*)?/g) || [];
    const guarded = (s.match(/git checkout -- data\/ \|\| true\n(?:[^\n]*\n){0,2}[ \t]*node scripts\/defer-guard\.mjs/g) || []).length;
    assert.ok(reverts.length >= 1, `${name}: no deferral branch found`);
    assert.equal(guarded, reverts.length, `${name}: every revert branch must call defer-guard`);
  }
});

test('every workflow is a valid job mapping: no duplicate key at job level', () => {
  // A job that already had an `env:` block and got a second one is invalid to GitHub, which rejects
  // the whole file: the workflow is listed as a failure named after its path and never runs. That is
  // how companies-daily, companies-weekly and japan-daily stopped on 15 Dec 2026. PyYAML silently
  // keeps the last duplicate, so this walks the job keys itself.
  const wf = path.join(here, '..', '.github', 'workflows');
  for (const name of fs.readdirSync(wf).filter((f) => f.endsWith('.yml'))) {
    const lines = fs.readFileSync(path.join(wf, name), 'utf8').split('\n');
    let inJobs = false;
    let seen = new Set();
    for (const line of lines) {
      if (/^jobs:\s*$/.test(line)) { inJobs = true; seen = new Set(); continue; }
      if (!inJobs) continue;
      if (/^\S/.test(line)) { inJobs = false; continue; }                     // left jobs:
      if (/^  [A-Za-z0-9_-]+:\s*$/.test(line)) { seen = new Set(); continue; } // new job
      const m = /^    ([A-Za-z0-9_-]+):/.exec(line);
      if (m) {
        assert.ok(!seen.has(m[1]), `${name}: duplicate job key "${m[1]}" — GitHub rejects the workflow file`);
        seen.add(m[1]);
      }
    }
  }
});
