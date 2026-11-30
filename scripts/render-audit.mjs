#!/usr/bin/env node
// Audit the Render workspace for anything that quietly spends the 750 free instance hours.
//
// Why this exists: a single always-warm free web service already costs 720–744 h in a 720–744 h
// month. The allowance is per WORKSPACE, not per service, so one forgotten duplicate service, one
// pulled-request preview, or one extra worker puts the whole workspace over and Render suspends every
// free service at once (this happened on 30 Nov 2026).
//
// Usage:
//   RENDER_API_KEY=rnd_... node scripts/render-audit.mjs
//
// The key only needs read access: Dashboard → Account Settings → API Keys.
// Exit code 1 means at least one thing needs a decision; 0 means the budget is clean.

const KEY = process.env.RENDER_API_KEY;
if (!KEY) {
  console.error('RENDER_API_KEY is not set. Create one at https://dashboard.render.com/u/settings#api-keys.');
  process.exit(2);
}

const API = 'https://api.render.com/v1';
const headers = { Authorization: `Bearer ${KEY}`, Accept: 'application/json' };

async function api(path) {
  const res = await fetch(`${API}${path}`, { headers });
  if (!res.ok) throw new Error(`GET ${path} -> ${res.status} ${await res.text()}`);
  return res.json();
}

async function listWorkspaces() {
  const out = [];
  let cursor = '';
  do {
    const page = await api(`/owners?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    for (const row of page) out.push(row.owner ?? row);
    cursor = page.at(-1)?.cursor ?? '';
  } while (cursor);
  return out;
}

// includePreviews=true is the important flag: preview services are real free instances too.
async function listServices(ownerId) {
  const out = [];
  let cursor = '';
  do {
    const qs = new URLSearchParams({ limit: '100', includePreviews: 'true', ownerId });
    if (cursor) qs.set('cursor', cursor);
    const page = await api(`/services?${qs}`);
    for (const row of page) out.push(row.service ?? row);
    cursor = page.at(-1)?.cursor ?? '';
  } while (cursor);
  return out;
}

const FREE_COMPUTE = new Set(['web_service', 'private_service', 'background_worker']);

const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
const budget = 750;
const windowHours = Number(process.env.WAKE_WINDOW_HOURS ?? 18); // 06:00–24:00 SGT

console.log(`\nRender free-instance-hour audit — ${new Date().toISOString().slice(0, 10)}`);
console.log(`Month length: ${daysInMonth} days = ${daysInMonth * 24} h. Allowance: ${budget} h (workspace-wide).`);
console.log(`Wake window in use: ${windowHours} h/day ≈ ${windowHours * daysInMonth} h before deploys/restarts.\n`);

const workspaces = await listWorkspaces();
const problems = [];
let freeCompute = 0;

for (const ws of workspaces) {
  const services = await listServices(ws.id);
  console.log(`Workspace: ${ws.name ?? ws.id} (${ws.id}) — ${services.length} service(s)`);
  if (!services.length) { console.log('  (none)\n'); continue; }

  for (const s of services) {
    const d = s.serviceDetails ?? {};
    const plan = d.plan ?? '-';
    const isFreeCompute = FREE_COMPUTE.has(s.type) && plan === 'free';
    if (isFreeCompute) freeCompute++;

    const flags = [];
    if (isFreeCompute) flags.push('FREE INSTANCE');
    if (s.previewOf || s.previewOfServiceId || s.type === 'preview') flags.push('PREVIEW');
    if (s.suspended === 'suspended') flags.push('SUSPENDED');
    if ((d.previews?.generation ?? 'off') !== 'off') flags.push(`PR-PREVIEWS:${d.previews.generation}`);
    if (s.autoDeployTrigger) flags.push(`autodeploy:${s.autoDeployTrigger}`);

    console.log(
      `  • ${s.name.padEnd(28)} ${String(s.type).padEnd(17)} ${String(plan).padEnd(6)} ` +
      `${(d.url ?? '').replace(/^https?:\/\//, '')}${flags.length ? `  [${flags.join(', ')}]` : ''}`
    );
  }

  // The only safe configuration is one free compute instance.
  const freeWeb = services.filter((s) => FREE_COMPUTE.has(s.type) && (s.serviceDetails?.plan === 'free'));
  if (freeWeb.length > 1) {
    problems.push(
      `${ws.name}: ${freeWeb.length} free compute services (${freeWeb.map((s) => s.name).join(', ')}). ` +
      'The 750 h is workspace-wide — delete or upgrade all but one.'
    );
  }
  for (const s of services) {
    if ((s.serviceDetails?.previews?.generation ?? 'off') !== 'off') {
      problems.push(`${ws.name}: ${s.name} has PR previews '${s.serviceDetails.previews.generation}'. Each preview is another free instance; set previews to off.`);
    }
  }
  console.log('');
}

if (problems.length) {
  console.log('Needs a decision:');
  for (const p of problems) console.log(`  ✗ ${p}`);
  console.log('\nAlso confirm in Dashboard → Billing → Included Usage that the month-to-date instance');
  console.log('hours match the wake window (18 h/day ≈ 558 h in a 31-day month).');
  process.exit(1);
}

console.log(`Clean: ${freeCompute} free compute service(s), no PR previews. That fits the budget if the`);
console.log('wake window holds and deploy churn stays modest.');
