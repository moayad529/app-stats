import { googleFiles } from './google.mjs';
import { addDays, daysIn } from './lib.mjs';

// يدمج تقارير Apple: اليومي أدق، ثم الشهري، ثم السنوي. ما ينقص من الأدق يُحسب كفرق حتى لا يتكرر أي رقم.
export function resolveApple(L) {
  const out = [];
  const minus = (rows, known) => {
    const m = new Map(rows.map(r => [r.slice(0, 5).join('\t'), [r[5], r[6]]]));
    for (const r of known) { const k = r.slice(0, 5).join('\t'), a = m.get(k) || [0, 0]; m.set(k, [a[0] - r[5], a[1] - r[6]]); }
    return [...m].filter(([, a]) => Math.abs(a[0]) > 1e-6 || Math.abs(a[1]) > 0.005).map(([k, a]) => [...k.split('\t'), ...a]);
  };
  const months = {};
  for (const [d, rows] of Object.entries(L.day)) { (months[d.slice(0, 7)] ||= { days: 0, rows: [] }).days++; months[d.slice(0, 7)].rows.push(...rows); out.push([d, rows]); }
  for (const [m, rows] of Object.entries(L.month)) {
    const k = months[m] ||= { days: 0, rows: [] };
    if (k.days < daysIn(m)) { out.push([m, minus(rows, k.rows)]); k.rows = rows; }
    k.full = true;
  }
  const yearOnly = [];
  for (const [y, rows] of Object.entries(L.year)) {
    const ms = Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
    if (ms.every(m => months[m] && (months[m].full || months[m].days === daysIn(m)))) continue;
    const rest = minus(rows, ms.flatMap(m => months[m]?.rows || []));
    if (rest.length) { out.push([y, rest]); yearOnly.push(+y); }
  }
  return { out, yearOnly };
}

export function publish(L, { today, fee, names, status, fx }) {
  const apps = [], byKey = {}, cs = [], ci = {}, acc = new Map(), missing = new Set();
  const inStore = [new Set(), new Set()];
  const app = (key, name) => {
    const nice = names[key.toLowerCase()] || name, k = names[key.toLowerCase()] ? 'n:' + nice : key.toLowerCase();
    if (byKey[k] === undefined) { byKey[k] = apps.length; apps.push({ name: nice || key }); }
    else if (name && apps[byKey[k]].name === key) apps[byKey[k]].name = nice;
    return byKey[k];
  };
  const country = c => { c = /^[A-Z]{2}$/.test(c) ? c : 'ZZ'; if (ci[c] === undefined) { ci[c] = cs.length; cs.push(c); } return ci[c]; };
  const usd = (v, cur) => { if (!v) return 0; const r = cur === 'USD' ? 1 : fx.rates[cur?.toLowerCase()]; if (!r) { missing.add(cur || '؟'); return 0; } return v / r; };
  const old = addDays(today, -430);
  const add = (p, a, s, c, i, v) => {
    if (!v) return; if (p.length === 10 && p < old) p = p.slice(0, 7);
    const k = `${p}|${a}|${s}|${country(c)}`; let r = acc.get(k); if (!r) acc.set(k, r = [0, 0, 0, 0, 0, 0]); r[i] += v;
  };
  const through = {};
  const seen = (s, d) => { if (!through[s] || d > through[s]) through[s] = d; };

  // Apple — الأعمدة: تحميل، إعادة تحميل، تحديث، مشتريات، ربح بالدولار، حذف
  const A = L.apple, sku = Object.fromEntries(Object.entries(A.apps).map(([id, a]) => [a.sku, id]));
  const aApp = id => { const a = A.apps[id] || {}; const i = app(a.bundle || id, a.name); inStore[0].add(i); return i; };
  const gApp = pkg => { const i = app(pkg); inStore[1].add(i); return i; };
  const { out, yearOnly } = resolveApple(A);
  for (const [p, rows] of out) {
    if (p.length === 10) seen('a', p);
    for (const [id, parent, k, c, cur, units, money] of rows) {
      const i = aApp(k === 'p' ? sku[parent] || parent || id : id);
      add(p, i, 0, c, { d: 0, r: 1, u: 2, p: 3, o: 3 }[k], units); add(p, i, 0, c, 4, usd(money, cur));
    }
  }
  for (const id of Object.keys(A.apps)) { const a = A.apps[id]; if (a.rating) apps[aApp(id)].ra = a.rating; }

  // Google
  const paid = new Set(), est = new Set(), active = {}, rate = {}, inst = {}, files = [...googleFiles(L.google)];
  for (const f of files) if (f.type === 'earnings/') paid.add(f.month);
  for (const f of files) {
    if (f.type === 'stats/installs/') (inst[`${f.pkg}|${f.month}`] ||= {})[f.dim] = f;
    else if (f.type === 'stats/ratings/') { if (f.data && (!rate[f.pkg] || rate[f.pkg][0] < f.month)) rate[f.pkg] = [f.month, f.data]; }
    else {
      const sales = f.type === 'sales/'; if (sales && paid.has(f.month)) continue;
      for (const [d, pkg, c, cur, n, v] of f.data) {
        const i = gApp(pkg || 'أخرى'), p = d || f.month; if (sales) est.add(f.month);
        add(p, i, 1, c, 3, n); add(p, i, 1, c, 4, usd(v, cur) * (sales ? 1 - fee : 1));
      }
    }
  }
  for (const [k, { country: byC, overview: ov }] of Object.entries(inst)) {
    const pkg = k.split('|')[0], i = gApp(pkg), sum = {};
    for (const [d, c, n, un, up] of byC?.data || []) {
      add(d, i, 1, c, 0, n); add(d, i, 1, c, 5, un); add(d, i, 1, c, 2, up);
      const s = sum[d] ||= [0, 0, 0]; s[0] += n; s[1] += un; s[2] += up; seen('g', d);
    }
    for (const [d, , n, un, up, act] of ov?.data || []) { // فرق الإجمالي عن مجموع الدول = دولة غير معروفة
      const s = sum[d] || [0, 0, 0]; seen('g', d);
      add(d, i, 1, 'ZZ', 0, Math.max(0, n - s[0])); add(d, i, 1, 'ZZ', 5, Math.max(0, un - s[1])); add(d, i, 1, 'ZZ', 2, Math.max(0, up - s[2]));
      if (act && (!active[pkg] || d > active[pkg][0])) active[pkg] = [d, act];
    }
  }
  for (const [p, [, v]] of Object.entries(active)) { const a = apps[gApp(p)]; a.act = (a.act || 0) + v; }
  for (const [p, [, v]] of Object.entries(rate)) apps[gApp(p)].rg = v;

  // نفس الاسم بمعرّفين مختلفين: ندمجهما فقط إذا كان واحد في Apple وواحد في Google
  const norm = t => t.normalize('NFKC').replace(/[\p{M}\p{Cf}\u0640]/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const byName = {}, to = apps.map((_, i) => i);
  apps.forEach((a, i) => (byName[norm(a.name)] ||= []).push(i));
  for (const g of Object.values(byName)) if (g.length === 2) {
    const a = g.find(i => inStore[0].has(i) && !inStore[1].has(i)), b = g.find(i => inStore[1].has(i) && !inStore[0].has(i));
    if (a !== undefined && b !== undefined) { apps[a] = { ...apps[b], ...apps[a] }; to[b] = a; }
  }
  const keep = apps.map((_, i) => i).filter(i => to[i] === i), at = i => keep.indexOf(to[i]);
  const merged = keep.map(i => apps[i]);

  const rows = [...acc].map(([k, v]) => { const [p, a, s, c] = k.split('|'); return [p, at(+a), +s, +c, ...v.map(x => +x.toFixed(4))]; }).sort((x, y) => x[0] < y[0] ? -1 : 1);
  return { v: 1, updated: new Date().toISOString(), apps: merged, countries: cs, rows, yearOnly, est: [...est].sort(), through, status,
    fx: { SAR: fx.rates.sar, date: fx.date }, missing: [...missing] };
}
