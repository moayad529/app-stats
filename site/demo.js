// أرقام وهمية لمعاينة اللوحة فقط.
export function demo() {
  let q = 7; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
  const countries = ['SA', 'AE', 'KW', 'EG', 'US', 'QA', 'BH', 'OM', 'JO', 'GB', 'MA', 'IQ', 'DE'], w = [44, 13, 9, 11, 6, 5, 3, 3, 3, 2, 3, 2, 1], gw = [30, 8, 5, 26, 4, 3, 2, 3, 5, 1, 9, 9, 1];
  const now = new Date(), end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 2)), rows = [];
  const put = (p, days, t) => [1, .55, .3].forEach((sz, a) => countries.forEach((_, c) => [0, 1].forEach(st => {
    const d = Math.round((st ? gw : w)[c] * sz * (st ? .7 : 1) * days * t * (.6 + rnd() * .8) * 1.2); if (!d) return;
    const pu = Math.round(d * (st ? .02 : .05) * (.5 + rnd())); rows.push([p, a, st, c, d, st ? 0 : Math.round(d * .3), Math.round(d * 1.4), pu, pu * 3.1, st ? Math.round(d * .35) : 0]);
  })));
  const y = end.getUTCFullYear(), m = end.getUTCMonth();
  for (let i = 40; i >= 14; i--) put(new Date(Date.UTC(y, m - i, 1)).toISOString().slice(0, 7), 30, 1.5 - i / 32);
  for (let d = new Date(Date.UTC(y, m - 13, 1)); d <= end; d = new Date(+d + 864e5)) put(d.toISOString().slice(0, 10), 1, (1.5 - (end - d) / 864e5 / 960) * ([5, 6].includes(d.getUTCDay()) ? 1.35 : 1));
  const e = end.toISOString().slice(0, 10);
  return { updated: now.toISOString(), countries, rows, yearOnly: [], est: [e.slice(0, 7)], missing: [], through: { a: e, g: e }, status: { a: { s: 'ok' }, g: { s: 'ok' } }, fx: { SAR: 3.75, date: e },
    apps: [{ name: 'تطبيق أ', ra: [4.7, 1830], rg: 4.5, act: 9400 }, { name: 'تطبيق ب', ra: [4.4, 610], rg: 4.2, act: 4100 }, { name: 'تطبيق ج', ra: [4.8, 240], rg: 4.6, act: 1900 }] };
}
