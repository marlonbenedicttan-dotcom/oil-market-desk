import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const policy = JSON.parse(fs.readFileSync(path.join(root, 'config', 'freshness-policy.json'), 'utf8'));

test('freshness policy names every repository dataset exactly once', () => {
  assert.equal(policy.version, 1);
  assert.ok(Array.isArray(policy.datasets) && policy.datasets.length >= 13);
  const ids = policy.datasets.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, 'dataset ids must be unique');
  for (const row of policy.datasets) {
    assert.match(row.id, /^[a-z0-9-]+$/);
    assert.ok(row.label && row.file && row.owner);
    assert.ok(Number.isFinite(row.maxAgeHours) && row.maxAgeHours > 0);
    assert.match(row.calendar, /^(trading|calendar)$/);
  }
});

test('freshness policy separates build, price-session, company-audit, and live-feed rules', () => {
  assert.ok(policy.priceMarkets?.length >= 10);
  assert.ok(policy.companyAudit?.maxDataAgeDays > 0);
  assert.ok(policy.companyAudit?.maxUniverseAgeDays > 0);
  assert.ok(policy.companyAudit?.maxFilingAgeDays > 0);
  assert.ok(policy.companyAudit?.maxBalanceSheetSkewDays > 0);
  assert.ok(policy.live?.commodityFuturesMaxAgeDays > 0);
  assert.ok(policy.live?.commoditySpotMaxAgeDays > 0);
  assert.ok(policy.live?.inventoryMaxAgeDays > 0);
});
