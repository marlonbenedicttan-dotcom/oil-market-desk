// Keep the watchtower warm while it is actually being read — and let it sleep when it isn't.
//
// Render's free plan gives the whole workspace 750 instance hours a month, and a month is 720–744
// hours. A five-minute ping around the clock therefore spends the entire allowance and the service is
// suspended before the month ends (it happened on 30 Nov 2026: 24/7 awake = ~720 h, plus a duplicate
// service and deploy restarts). The free tier cannot run 24/7 — that is arithmetic, not a setting.
//
// So the ping runs only inside a wake window in Singapore time: 06:00–24:00, 18 hours a day. That is
// ~558 hours in a 31-day month, leaving ~190 for deploys and restarts. Outside the window the service
// sleeps; the first visit after 06:00 shows the loading beacon for ~20–30 s while it boots.
//
// The window also covers the 07:00 SGT digest (23:00 UTC), which needs the process awake to send.
//
// Deploy (one command, after `npx wrangler login`):
//   cd workers/keepalive && npx wrangler deploy
//
// Test by hand (always wakes, whatever the hour):
//   curl https://watchtower-keepalive.marlonbenedicttan.workers.dev
const TARGET = 'https://oil-market-desk.onrender.com/health';

// Singapore is UTC+8 all year, so the hour is arithmetic rather than a timezone database.
const WAKE_FROM_HOUR = 6;    // 06:00 SGT
const WAKE_TO_HOUR = 24;     // midnight SGT
const sgtHour = () => (new Date().getUTCHours() + 8) % 24;
const awake = () => { const h = sgtHour(); return h >= WAKE_FROM_HOUR && h < WAKE_TO_HOUR; };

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

export default {
  async scheduled(event, env, ctx) {
    if (!awake()) {
      console.log(`sleep window (${sgtHour()}:xx SGT) — no ping, the instance may sleep`);
      return;
    }
    ctx.waitUntil(ping());
  },
  // A manual request always pings: that is how you warm the desk outside the window.
  async fetch() {
    const line = `${awake() ? 'wake window' : 'outside the window (manual wake)'} · ${await ping()}`;
    return new Response(line, { headers: { 'content-type': 'text/plain' } });
  },
};
