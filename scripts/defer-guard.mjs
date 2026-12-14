// A deferred refresh keeps the previous dataset and exits green. That is right for one flaky day and
// wrong when the same blocker persists: in December 2026 Indonesia sat 17 days, South Africa 14 and
// Australia 4 behind their prices while every run was green, because each blocker (an audit count, a
// hard-coded test number, a partial upstream session) deferred forever.
//
// So after a workflow has reverted `data/` to HEAD, it calls this. The question is no longer "did this
// run fail?" but "is what is still published past its cadence?". If it is, the deferral is an outage:
// exit 1, turn the run red, and let GitHub send the email the `::warning::` never did. One miss stays
// green; the second goes red.
//
//   node scripts/defer-guard.mjs data/indonesia.json:60 [data/korea.json:48 ...]
//
// The limit is in hours and sits just under the freshness check's ceiling (CHECK in
// scripts/check-freshness.mjs: 72h US/JP/KR, 84h the rest) so that the second missed session is the
// one that fails, not the third. With no argument the guard prints a warning and passes, so a
// workflow that forgets to pass its file cannot turn every deferral red by accident.
import { readFileSync } from 'node:fs';

const specs = process.argv.slice(2);
if (!specs.length) {
  console.log('::warning::defer-guard: no dataset given — nothing to check');
  process.exit(0);
}

let stale = false;
for (const spec of specs) {
  const [file, limitArg] = spec.split(':');
  const limit = Number(limitArg) || 60;
  let ageH = null;
  try {
    const d = JSON.parse(readFileSync(file, 'utf8'));
    const stamp = d.updated || d.fetched || null;
    if (stamp) ageH = (Date.now() - Date.parse(stamp)) / 36e5;
  } catch { /* missing or unreadable counts as stale */ }
  if (ageH == null || !Number.isFinite(ageH) || ageH >= limit) {
    console.log(`::error::${file} was last published ${ageH == null ? 'never' : `${ageH.toFixed(1)}h ago`} (limit ${limit}h) and this refresh deferred again — the published data is now stale, not merely late`);
    stale = true;
  } else {
    console.log(`${file}: last published ${ageH.toFixed(1)}h ago (limit ${limit}h) — deferral is still a retry; the next run tries again`);
  }
}
process.exit(stale ? 1 : 0);
