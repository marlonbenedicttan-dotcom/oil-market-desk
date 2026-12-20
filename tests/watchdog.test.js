import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDeployment, issueBody } from '../src/watchdog.js';

const NOW = Date.parse('2026-12-20T04:00:00Z');
const FRESH = {
  health: { ok: true, version: 'c72fcb1', uptime: 100 },
  market: {
    updated: '2026-12-20T03:59:30Z',
    benchmarks: Array.from({ length: 35 }, (_, i) => ({
      id: `b${i}`,
      paper: 100 + i,
      paperDate: i === 0 ? '2026-12-18' : '2026-12-18',
    })),
  },
  inventories: {
    items: [1, 2, 3, 4, 5].map((n) => ({ key: `s${n}`, period: '2026-12-11', value: n })),
    gas: { period: '2026-12-18', value: 3500 },
  },
};

test('watchdog passes a healthy deployment and reports every checked endpoint', () => {
  const r = evaluateDeployment({ ...FRESH, now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.failures.length, 0);
  assert.ok(r.checks.length >= 5);
  assert.deepEqual(r.checks.filter((c) => !c.ok), []);
});

test('watchdog fails when health, market or inventories are unreachable', () => {
  const r = evaluateDeployment({ health: { error: 'timeout' }, market: { error: 'HTTP 503' }, inventories: null, now: NOW });
  assert.equal(r.ok, false);
  assert.ok(r.failures.some((f) => /health/i.test(f.check)));
  assert.ok(r.failures.some((f) => /market/i.test(f.check)));
  assert.ok(r.failures.some((f) => /inventor/i.test(f.check)));
});

test('watchdog fails on malformed health, stale market board and empty inventories', () => {
  const stale = {
    health: { ok: false, version: '' },
    market: { updated: '2026-12-20T03:00:00Z', benchmarks: [] },
    inventories: { items: [], gas: null },
  };
  const r = evaluateDeployment({ ...stale, now: NOW });
  assert.equal(r.ok, false);
  assert.ok(r.failures.some((f) => /health/i.test(f.check)));
  assert.ok(r.failures.some((f) => /market response/i.test(f.check)));
  assert.ok(r.failures.some((f) => /market freshness/i.test(f.check)));
  assert.ok(r.failures.some((f) => /inventor/i.test(f.check)));
});

test('watchdog fails when market prices are old even if the server timestamp is new', () => {
  const old = {
    ...FRESH,
    market: { updated: '2026-12-20T03:59:30Z', benchmarks: Array.from({ length: 35 }, (_, i) => ({ id: `b${i}`, paper: 10, paperDate: '2026-12-01' })) },
  };
  const r = evaluateDeployment({ ...old, now: NOW });
  assert.equal(r.ok, false);
  assert.ok(r.failures.some((f) => /price date/i.test(f.check)));
});

test('watchdog issue body lists failed checks and never includes secret fields', () => {
  const r = evaluateDeployment({
    ...FRESH,
    health: { ok: false, version: 'x', EIA_API_KEY: 'SECRET-KEY', token: 'SECRET-TOKEN' },
    now: NOW,
  });
  const body = issueBody(r, 'https://github.com/x/y/actions/runs/1', NOW);
  assert.match(body, /Deployment watchdog failed/);
  assert.match(body, /health/);
  assert.match(body, /actions\/runs\/1/);
  assert.doesNotMatch(body, /SECRET-KEY|SECRET-TOKEN/);
  assert.match(body, /2026-12-20T04:00:00/);
});
