import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'notify-alert.mjs');

test('alert notifier skips cleanly when no external channel is configured', () => {
  const env = { PATH: process.env.PATH };
  const r = spawnSync(process.execPath, [script], {
    env: { ...env, ALERT_SUBJECT: 'test', ALERT_TEXT: 'hello' },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /no external channel configured/);
});
