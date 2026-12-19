import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const policy = JSON.parse(readFileSync(join(root, 'config', 'freshness-policy.json'), 'utf8'));

console.log('Freshness policy v' + policy.version);
for (const row of policy.datasets) {
  console.log(`- ${row.label}: ${row.maxAgeHours}h build age · owner ${row.owner}`);
}
console.log(`- Price rows: max 1 trading session behind; Australia allows ${policy.priceMarkets.find((x) => x.id === 'australia')?.maxBehindShare * 100}% carried/missing share`);
console.log(`- Company audit: data ${policy.companyAudit.maxDataAgeDays}d · universe ${policy.companyAudit.maxUniverseAgeDays}d · filings ${policy.companyAudit.maxFilingAgeDays}d · balance-period skew ${policy.companyAudit.maxBalanceSheetSkewDays}d`);
console.log(`- Live feeds: futures ${policy.live.commodityFuturesMaxAgeDays}d · spot ${policy.live.commoditySpotMaxAgeDays}d · inventories ${policy.live.inventoryMaxAgeDays}d`);
