// Compact in-memory source-health registry for /health. No keys, tokens or raw upstream bodies:
// only the provider name, state, timestamps, status code, error class and optional fallback mode.
const PROVIDERS = ['yahoo', 'fred', 'eia', 'treasury'];

export function createSourceRegistry(now = () => Date.now()) {
  const map = new Map(PROVIDERS.map((provider) => [provider, {
    provider, state: 'unknown', lastAttemptAt: null, lastSuccessAt: null,
    lastFailureAt: null, failureCount: 0, lastError: null, lastFallback: null, lastStatus: null,
  }]));
  const stamp = () => new Date(now()).toISOString();

  function note(provider, ok, info = {}) {
    if (!map.has(provider)) {
      map.set(provider, {
        provider, state: 'unknown', lastAttemptAt: null, lastSuccessAt: null,
        lastFailureAt: null, failureCount: 0, lastError: null, lastFallback: null, lastStatus: null,
      });
    }
    const row = map.get(provider);
    row.lastAttemptAt = stamp();
    if (ok) {
      row.state = 'healthy';
      row.lastSuccessAt = row.lastAttemptAt;
      row.failureCount = 0;
      row.lastError = null;
      row.lastFallback = info.fallback || null;
      row.lastStatus = Number.isFinite(info.status) ? info.status : 200;
    } else {
      row.lastFailureAt = row.lastAttemptAt;
      row.failureCount += 1;
      row.state = info.blocked ? 'blocked' : row.lastSuccessAt ? 'degraded' : 'down';
      row.lastError = String(info.error || 'unavailable').slice(0, 120);
      row.lastFallback = info.fallback || null;
      row.lastStatus = Number.isFinite(info.status) ? info.status : null;
    }
    return { ...row };
  }

  function snapshot() {
    return Object.fromEntries([...map.entries()].map(([provider, row]) => [provider, { ...row }]));
  }
  return { note, snapshot };
}
