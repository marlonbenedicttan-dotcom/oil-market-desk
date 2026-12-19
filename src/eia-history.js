const MONTHS = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
};

const clean = (s) => String(s || '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// EIA's public historical HTML remains available when the JSON API edge is blocked. The table groups
// five weekly date/value pairs under a YYYY-Mon row; blank pairs are normal at month boundaries.
export function parseEiaHistory(html, limit = 320) {
  const rows = new Map();
  const monthRows = /<td\s+class=['"]B6['"][^>]*>(?:(?:&nbsp;)|\s)*(\d{4})-([A-Za-z]{3})\s*<\/td>([\s\S]*?)<\/tr>/gi;
  const pair = /<td\s+class=['"]B5['"][^>]*>([\s\S]*?)<\/td>\s*<td\s+class=['"]B3['"][^>]*>([\s\S]*?)<\/td>/gi;
  for (const month of String(html || '').matchAll(monthRows)) {
    const year = month[1];
    const mm = MONTHS[month[2]];
    if (!mm) continue;
    for (const p of month[3].matchAll(pair)) {
      const md = clean(p[1]);
      const value = Number(clean(p[2]).replace(/,/g, ''));
      if (!/^\d{2}\/\d{2}$/.test(md) || !Number.isFinite(value)) continue;
      const [m, d] = md.split('/');
      if (m !== mm) continue;
      rows.set(`${year}-${mm}-${d}`, value);
    }
  }
  return [...rows].sort(([a], [b]) => a.localeCompare(b)).slice(-Math.max(1, limit)).map(([period, value]) => ({ period, value }));
}
