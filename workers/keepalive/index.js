// Keep the watchtower warm while it is actually being read — and let it sleep when it isn't.
//
// Render's free plan gives the whole workspace 750 instance hours a month, and a month is 672–744
// hours. A five-minute ping around the clock therefore spends the entire allowance and the service is
// suspended before the month ends (it happened on 30 Nov 2026: 24/7 awake = ~720 h, plus deploy
// restarts). The free tier cannot run 24/7 — that is arithmetic, not a setting.
//
// So the ping runs inside a wake window, sized from the month itself:
//
//   31-day month → 20 h/day (04:00–24:00 SGT) ≈ 620 h
//   30-day month → 21 h/day (03:00–24:00 SGT) ≈ 630 h
//   28-day month → 22 h/day (02:00–24:00 SGT) ≈ 616 h
//
// MONTH_CAP_HOURS = 640 leaves ~110 h for zero-downtime deploy overlaps and restarts, which is the
// real second consumer (~12–14 bot commits a day, each a deploy). The window always sleeps the quiet
// 02:00–04:00 block and always includes 05:00 SGT (the US close) and 07:00 SGT (the digest, 23:00
// UTC), which need the process awake.
//
// Deploy (one command, after `npx wrangler login`):
//   cd workers/keepalive && npx wrangler deploy
//
// Test by hand (always wakes, whatever the hour):
//   curl https://watchtower-keepalive.marlonbenedicttan.workers.dev
const TARGET = 'https://oil-market-desk.onrender.com/health';

// Singapore is UTC+8 all year, so the hour is arithmetic rather than a timezone database.
const MONTH_CAP_HOURS = 640;   // keep >=110 h of the 750 for deploys/restarts
const sgtNow = () => new Date(Date.now() + 8 * 3600e3);
const sgtHour = () => sgtNow().getUTCHours();
const daysThisMonth = () =>
  new Date(Date.UTC(sgtNow().getUTCFullYear(), sgtNow().getUTCMonth() + 1, 0)).getUTCDate();
const windowHours = () => Math.min(24, Math.max(18, Math.floor(MONTH_CAP_HOURS / daysThisMonth())));
const wakeFromHour = () => 24 - windowHours();
const awake = () => { const h = sgtHour(); return h >= wakeFromHour() && h < 24; };

async function ping() {
  const t0 = Date.now();
  try {
    const r = await fetch(TARGET, { cf: { cacheTtl: 0, cacheEverything: false } });
    const line = `${TARGET} -> ${r.status} in ${Date.now() - t0}ms`;
    console.log(line);          // visible in `wrangler tail` and the dashboard logs
    return line;
  } catch (e) {
    const line = `${TARGET} -> ${e.message}`;
    console.error(line);
    return line;
  }
}

// EIA proxy. Render's egress receives an HTML 403 from api.eia.gov's Akamai edge while the key is
// fine (/api/eia-check: blocked:true, code:null). Cloudflare reaches the same API from a different
// network; the server sends its own key in the query (nothing is stored here) and only the read
// routes the app uses are forwarded, GET only. /eia/v2/... -> https://api.eia.gov/v2/...
const EIA_ORIGIN = 'https://api.eia.gov';
const EIA_ROUTES = /^\/v2\/(petroleum|natural-gas)\/[a-z0-9/_-]+$/i;
async function eiaProxy(url, request, env) {
  const path = url.pathname.replace(/^\/eia/, '');
  if (!EIA_ROUTES.test(path)) return new Response('not allowed', { status: 400 });
  const reqHeaders = { 'User-Agent': 'Mozilla/5.0 (oil-basis)', Accept: 'application/json' };
  const up = new URL(`${EIA_ORIGIN}${path}${url.search}`);
  const secret = (env && env.EIA_API_KEY) || '';
  if (secret) {
    up.searchParams.delete('api_key');
    reqHeaders['X-Api-Key'] = secret;
  } else {
    const apiKey = request.headers.get('X-Api-Key') || up.searchParams.get('api_key');
    if (apiKey) { up.searchParams.delete('api_key'); reqHeaders['X-Api-Key'] = apiKey; }
  }
  const r = await fetch(up.toString(), { method: 'GET', headers: reqHeaders });
  const headers = new Headers(r.headers);
  headers.set('cache-control', 'no-store');
  return new Response(r.body, { status: r.status, headers });
}

export default {
  async scheduled(event, env, ctx) {
    if (!awake()) {
      console.log(`sleep window (${sgtHour()}:xx SGT, wake from ${wakeFromHour()}:00) — no ping`);
      return;
    }
    ctx.waitUntil(ping());
  },
  // A manual request always pings: that is how you warm the desk outside the window.
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/eia/')) return eiaProxy(url, request, env);
    const state = awake()
      ? `wake window ${wakeFromHour()}:00–24:00 SGT (${windowHours()} h/day)`
      : `outside the window ${wakeFromHour()}:00–24:00 SGT (manual wake)`;
    return new Response(`${state} · ${await ping()}`, { headers: { 'content-type': 'text/plain' } });
  },
};
