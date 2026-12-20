import test from 'node:test';
import assert from 'node:assert/strict';
import { createSourceRegistry } from '../src/source-health.js';

test('source registry starts unknown, tracks success and failure without leaking payloads', () => {
  let t = Date.parse('2026-12-20T05:00:00Z');
  const reg = createSourceRegistry(() => t);
  const start = reg.snapshot();
  assert.deepEqual(Object.keys(start).sort(), ['eia', 'fred', 'treasury', 'yahoo']);
  assert.equal(start.eia.state, 'unknown');

  t += 1000;
  reg.note('eia', true, { status: 200 });
  let s = reg.snapshot().eia;
  assert.equal(s.state, 'healthy');
  assert.equal(s.lastStatus, 200);
  assert.equal(s.failureCount, 0);
  assert.equal(s.lastAttemptAt, '2026-12-20T05:00:01.000Z');

  t += 1000;
  s = reg.note('eia', false, { status: 403, blocked: true, error: 'HTTP 403 HTML' });
  assert.equal(s.state, 'blocked');
  assert.equal(s.failureCount, 1);
  assert.equal(s.lastStatus, 403);
  assert.equal(s.lastError, 'HTTP 403 HTML');
  assert.doesNotMatch(JSON.stringify(reg.snapshot()), /api_key|token|secret|SECRET/i);

  t += 1000;
  reg.note('eia', true, { status: 200 });
  s = reg.snapshot().eia;
  assert.equal(s.state, 'healthy');
  assert.equal(s.failureCount, 0);
  assert.equal(s.lastError, null);
});

test('a provider that has never succeeded reports down rather than degraded', () => {
  const reg = createSourceRegistry(() => Date.parse('2026-12-20T05:00:00Z'));
  const s = reg.note('yahoo', false, { status: 429, error: 'yahoo -> 429' });
  assert.equal(s.state, 'down');
  assert.equal(s.lastSuccessAt, null);
});
