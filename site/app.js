import { demo } from './demo.js';

const root = document.getElementById('root'), tip = document.getElementById('tip');
const h = (tag, props, ...kids) => {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t || 'div'); if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k in e && k !== 'list' ? e[k] = v : v != null && e.setAttribute(k, v);
  e.append(...kids.flat().filter(x => x != null && x !== false)); return e;
};
const s = (tag, a, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };

/* ---------- التشفير والحفظ على الجهاز ---------- */
const b64 = x => Uint8Array.from(atob(x), c => c.charCodeAt(0));
async function derive(pass, env) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(env.salt), iterations: env.iter }, k, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
async function decrypt(key, env) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(env.iv) }, key, b64(env.ct));
  return new Response(new Blob([pt]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}
const store = (mode, fn) => new Promise((ok, no) => {
  const r = indexedDB.open('app-stats', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => no(r.error);
  r.onsuccess = () => { const q = fn(r.result.transaction('k', mode).objectStore('k')); q.onsuccess = () => { ok(q.result); r.result.close(); }; q.onerror = () => no(q.error); };
});
const saved = { get: () => store('readonly', o => o.get('key')).catch(() => null), set: k => store('readwrite', o => o.put(k, 'key')).catch(() => {}), clear: () => store('readwrite', o => o.delete('key')).catch(() => {}) };

/* ---------- الدخول ---------- */
async function start() {
  if (new URLSearchParams(location.search).has('demo')) return show(demo(), true);
  let env = null, broken = false;
  try { const r = await fetch('data.enc', { cache: 'no-store' }); if (r.ok) env = await r.json(); else broken = r.status !== 404; } catch { broken = true; }
  if (env) { const k = await saved.get(); if (k) try { return show(await decrypt(k, env)); } catch { await saved.clear(); } }
  gate(env, broken);
}
function gate(env, broken) {
  const pillars = h('div.pillars', { ariaHidden: 'true' }, h('i'), h('i')), demoLink = h('button.link', { type: 'button', onclick: () => show(demo(), true) }, 'شاهد اللوحة ببيانات تجريبية');
  if (!env) return root.replaceChildren(h('div.gate', {}, h('form', { onsubmit: e => e.preventDefault() }, pillars,
    h('h1', {}, broken ? 'تعذر تحميل البيانات' : 'الموقع جاهز وينتظر بياناتك'),
    h('p', {}, broken ? 'تأكد من اتصالك ثم حدّث الصفحة.' : 'أضف مفاتيح Apple وGoogle في أسرار المستودع، ثم شغّل «تحديث الإحصائيات» من تبويب Actions. الخطوات في ملف README.'), demoLink)));
  const pass = h('input', { type: 'password', id: 'pass', autocomplete: 'current-password', required: true });
  const keep = h('input', { type: 'checkbox' }), err = h('p.err', { role: 'alert' }), go = h('button.primary', { type: 'submit' }, 'دخول');
  root.replaceChildren(h('div.gate', {}, h('form', { onsubmit: async e => {
    e.preventDefault(); err.textContent = ''; go.disabled = true; go.textContent = 'جارٍ فتح البيانات…';
    try {
      const k = await derive(pass.value, env), data = await decrypt(k, env);
      if (keep.checked) await saved.set(k); show(data);
    } catch (x) {
      err.textContent = typeof DecompressionStream === 'undefined' ? 'متصفحك قديم. حدّثه ثم حاول مرة ثانية.' : x.name === 'OperationError' ? 'الرقم السري غير صحيح.' : 'تعذر فتح البيانات. حدّث الصفحة وحاول مرة ثانية.';
      go.disabled = false; go.textContent = 'دخول'; pass.select();
    }
  } }, pillars, h('h1', {}, 'إحصائيات تطبيقاتي'), h('label', { htmlFor: 'pass' }, 'الرقم السري'), pass, h('label.check', {}, keep, 'تذكرني على هذا الجهاز'), err, go)));
  pass.focus();
}

/* ---------- الأرقام والتواريخ ---------- */
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }), cf = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const region = new Intl.DisplayNames('ar', { type: 'region' }), cname = c => c === 'ZZ' ? 'غير محددة' : c === 'XK' ? 'كوسوفو' : (() => { try { return region.of(c); } catch { return c; } })();
const df = o => new Intl.DateTimeFormat('ar-u-nu-latn-ca-gregory', { timeZone: 'UTC', ...o });
const dDay = df({ day: 'numeric', month: 'long', year: 'numeric' }), dMon = df({ month: 'long', year: 'numeric' }), dShort = df({ day: 'numeric', month: 'short' }), dM = df({ month: 'short' });
const at = p => new Date((p + '-01-01').slice(0, 10) + 'T00:00:00Z');
const label = p => p.length === 4 ? p : p.length === 7 ? dMon.format(at(p)) : dDay.format(at(p));
const plus = (d, n) => new Date(+at(d) + n * 864e5).toISOString().slice(0, 10);
const plusM = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
const n = t => h('span.n', {}, t);
const DL = 4, RD = 5, UP = 6, PU = 7, REV = 8, UN = 9; // مواضع الأعمدة في الصف

/* ---------- اللوحة ---------- */
const S = { store: 'all', app: -1, range: 'all', cur: 'SAR', m: 'dl', by: '', all: false };
let D, isDemo;
function show(data, dm = false) {
  D = data; isDemo = dm; S.app = -1;
  const l = D.rows.filter(r => r[0].length > 4).reduce((a, r) => r[0] < a ? r[0] : a, '9999');
  D.fine = l; D.first = D.rows.reduce((a, r) => r[0] < a ? r[0] : a, '9999');
  const t = Object.values(D.through).sort(); D.max = t.at(-1) || new Date().toISOString().slice(0, 10);
  // المتجران لا يتأخران بنفس المدة: نقف عند آخر يوم متوفر في الاثنين حتى تكون المقارنة عادلة
  D.both = t.length > 1 && (at(t[1]) - at(t[0])) / 864e5 <= 7 ? t[0] : D.max;
  render();
}
const has = i => D.status[i ? 'g' : 'a'].s !== 'off' && (S.store === 'all' || +S.store === i);
const usd = v => S.cur === 'SAR' ? v * D.fx.SAR : v;
const unit = () => S.cur === 'SAR' ? 'ر.س' : '$';
const val = (v, m = S.m) => m === 'dl' ? nf.format(v) : nf.format(usd(v));
const short = (v, m = S.m) => { if (m !== 'dl') v = usd(v); return Math.abs(v) < 1e5 ? nf.format(v) : cf.format(v); };

function span(off = 0) {
  if (S.range === 'all') return null;
  if (S.range === '12') { const e = plusM(D.end.slice(0, 7), -12 * off); return { a: plusM(e, -11), b: e, len: 7 }; }
  const k = +S.range, b = plus(D.end, -k * off); return { a: plus(b, 1 - k), b, len: 10 };
}
function select(sp) {
  return D.rows.filter(r => (S.store === 'all' || r[2] === +S.store) && (S.app < 0 || r[1] === S.app) && (!sp || (r[0].length >= sp.len && r[0].slice(0, sp.len) >= sp.a && r[0].slice(0, sp.len) <= sp.b)));
}
const sum = (rows, i) => rows.reduce((a, r) => a + r[i], 0);
const col = () => S.m === 'dl' ? DL : REV;

function render() {
  tip.hidden = true;
  D.end = S.store === 'all' ? D.both : D.through[S.store === '0' ? 'a' : 'g'] || D.both;
  const focus = document.activeElement?.dataset?.f, rows = select(span()), sp = span();
  const set = (k, v) => () => { S[k] = v; if (k !== 'all') S.all = false; if (k === 'store') S.by = ''; render(); };
  const seg = (k, opts, name) => h('div.seg', { role: 'group', 'aria-label': name }, opts.map(([v, t]) => h('button', { type: 'button', 'data-f': k + v, ariaPressed: String(S[k] === v), onclick: set(k, v) }, t)));
  const pickr = (k, opts, name) => { const e = h('select', { 'aria-label': name, 'data-f': k, onchange: () => { S[k] = k === 'app' ? +e.value : e.value; S.by = ''; S.all = false; render(); } }, opts.map(([v, t]) => h('option', { value: v }, t))); e.value = S[k]; return e; };

  const prev = span(1), ok = prev && prev.a >= D.fine.slice(0, prev.len) && !(has(0) && D.yearOnly.some(y => y >= +prev.a.slice(0, 4)));
  const before = ok ? select(prev) : null;
  const est = D.est.filter(m => !sp || (m >= sp.a.slice(0, 7) && m <= sp.b.slice(0, 7)));
  const head = (m, title) => {
    const i = m === 'dl' ? DL : REV, a = sum(rows.filter(r => !r[2]), i), g = sum(rows.filter(r => r[2]), i), t = a + g;
    const A = h('i.a'), G = h('i.g'); A.style.flexGrow = Math.max(a, 0); G.style.flexGrow = Math.max(g, 0);
    const p = before && sum(before, i), dl = p > 0 ? (t - p) / p * 100 : null;
    return h('button.head', { type: 'button', 'data-f': 'm' + m, ariaPressed: String(S.m === m), onclick: set('m', m) },
      h('span.cap', {}, title, dl != null && h('span.muted', {}, dl >= 0 ? 'أعلى ' : 'أقل ', n(Math.abs(dl).toFixed(0) + '%'), ' من الفترة السابقة')),
      h('span.big', {}, n(val(t, m)), m === 'rev' ? h('small', { }, ' ' + unit()) : ''),
      t > 0 && h('span.split', { ariaHidden: 'true' }, a > 0 && A, g > 0 && G),
      h('span.legend', {}, has(0) && h('span.k.ka', {}, 'App Store ', n(val(a, m))), has(1) && h('span.k.kg', {}, 'Google Play ', n(val(g, m)))));
  };
  const ranges = [['all', 'منذ البداية'], ['12', 'آخر 12 شهرًا'], ['90', 'آخر 90 يومًا'], ['30', 'آخر 30 يومًا'], ['7', 'آخر 7 أيام']];
  root.replaceChildren(h('div.wrap', {},
    h('header.top', {}, h('h1', {}, 'إحصائيات تطبيقاتي'),
      seg('store', [['all', 'الكل'], ['0', 'App Store'], ['1', 'Google Play']], 'المتجر'),
      D.apps.length > 1 && pickr('app', [[-1, 'كل التطبيقات'], ...D.apps.map((a, i) => [i, a.name])], 'التطبيق'), pickr('range', ranges, 'الفترة'), seg('cur', [['SAR', 'ر.س'], ['USD', '$']], 'العملة'),
      h('button.quiet', { type: 'button', onclick: async () => { await saved.clear(); location.href = location.pathname; } }, 'خروج')),
    isDemo && h('p.note', {}, 'هذه أرقام تجريبية وليست أرقام تطبيقاتك.'),
    ['a', 'g'].filter(k => D.status[k].s === 'error').map(k => h('p.note.bad', {}, `تعذر تحديث ${k === 'a' ? 'App Store' : 'Google Play'}، والأرقام المعروضة من آخر تحديث ناجح. ${D.status[k].msg}`)),
    D.missing.length > 0 && h('p.note.bad', {}, `ما لقينا سعر صرف لهذه العملات فلم تُحسب أرباحها: ${D.missing.join('، ')}`),
    h('section.board', {}, h('div.heads', {}, head('dl', 'التحميلات'), head('rev', 'صافي أرباحك')), chart(rows, sp, seg)),
    h('div.two', {}, countries(rows), facts(rows)),
    S.app < 0 && D.apps.length > 1 && appsTable(rows),
    h('footer', {},
      h('p', {}, 'آخر تحديث: ', new Intl.DateTimeFormat('ar-u-nu-latn-ca-gregory', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(D.updated)), sp ? `. الفترة المعروضة: من ${label(sp.a)} إلى ${label(sp.b)}.` : D.first !== '9999' ? `. أول بيانات متوفرة: ${label(D.first)}.` : ''),
      h('p', {}, `الأرباح بعد خصم عمولة المتجر، محوّلة بسعر صرف ${D.fx.date}، فقد تختلف قليلًا عن المبلغ المحوّل لحسابك.`),
      est.length > 0 && has(1) && h('p', {}, `أرباح Google Play لـ ${est.map(label).join('، ')} تقديرية إلى أن يصدر تقرير الأرباح النهائي.`)))) ;
  if (focus) root.querySelector(`[data-f="${CSS.escape(focus)}"]`)?.focus();
}

function chart(rows, sp, seg) {
  const i = col(), yo = D.yearOnly.length > 0 && rows.some(r => r[0].length === 4);
  if (!sp && !S.by) S.by = yo ? 'y' : 'm';
  const len = sp ? sp.len : S.by === 'y' ? 4 : 7, b = new Map();
  let hidden = false;
  for (const r of rows) { if (r[0].length < len) { hidden = true; continue; } const k = r[0].slice(0, len), v = b.get(k) || [0, 0]; v[r[2]] += r[i]; b.set(k, v); }
  // نملأ الفترات الفارغة حتى يكون محور الزمن متصلًا
  const ks = [...b.keys()].sort(), pts = [];
  if (ks.length) { let k = sp ? sp.a : ks[0]; const e = sp ? sp.b : ks.at(-1); while (k <= e) { pts.push([k, ...(b.get(k) || [0, 0])]); k = len === 4 ? String(+k + 1) : len === 7 ? plusM(k, 1) : plus(k, 1); } }
  const what = S.m === 'dl' ? 'التحميلات' : 'الأرباح', title = `${what} ${len === 4 ? 'لكل سنة' : len === 7 ? 'لكل شهر' : 'لكل يوم'}`;
  const box = h('div.panel', {}, h('div.bar', {}, h('h2', {}, title), !sp && seg('by', [['y', 'سنوي'], ['m', 'شهري']], 'التجميع')));
  if (!pts.some(p => p[1] || p[2])) { box.append(h('p.empty', {}, 'ما فيه بيانات في هذه الفترة.')); return box; }
  const W = Math.max(300, Math.min(root.clientWidth || 1000, 1120) - (innerWidth <= 560 ? 52 : 104)), H = 260, L = 46, B = 26, T = 10;
  const max = Math.max(...pts.map(p => Math.max(p[1], 0) + Math.max(p[2], 0))), raw = (S.m === 'dl' ? max : usd(max)) / 4 || 1, mag = 10 ** Math.floor(Math.log10(raw));
  let step = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= raw); if (S.m === 'dl') step = Math.max(1, Math.ceil(step));
  const top = step * Math.max(1, Math.ceil((S.m === 'dl' ? max : usd(max)) / step)), y = v => T + (H - T - B) * (1 - (S.m === 'dl' ? v : usd(v)) / top);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': title });
  for (let v = 0; v <= top + 1e-9; v += step) { const Y = T + (H - T - B) * (1 - v / top); const t = s('text', { x: L - 8, y: Y + 4, 'text-anchor': 'end' }); t.textContent = v < 1e4 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : cf.format(v); svg.append(s('line', { class: 'grid', x1: L, x2: W, y1: Y, y2: Y }), t); }
  const bw = (W - L) / pts.length, w = Math.max(1, Math.min(24, bw * .7)), every = Math.ceil(pts.length / Math.floor((W - L) / (len === 4 ? 56 : 86)));
  const bar = (x, y0, y1, c, round) => { const q = round ? Math.min(4, w / 2, y0 - y1) : 0; return s('path', { class: c, d: `M${x} ${y0}V${y1 + q}q0 ${-q} ${q} ${-q}h${w - 2 * q}q${q} 0 ${q} ${q}V${y0}Z` }); };
  pts.forEach(([k, a, g], j) => {
    a = Math.max(a, 0); g = Math.max(g, 0); const x = L + bw * j + (bw - w) / 2, y0 = y(0), ya = y(a), gap = a && g && y0 - y(a) > 3 ? 2 : 0;
    if (a) svg.append(bar(x, y0, ya, 'fa', !g)); if (g) svg.append(bar(x, ya - gap, Math.min(y(a + g), ya - gap), 'fg', true));
    if ((pts.length - 1 - j) % every === 0) { const t = s('text', { x: x + w / 2, y: H - 6, 'text-anchor': j === pts.length - 1 && bw < 40 ? 'end' : 'middle' }); if (j === pts.length - 1 && bw < 40) t.setAttribute('x', W); t.textContent = len === 4 ? k : len === 7 ? (k.endsWith('-01') || every > 1 || j === 0 ? `${dM.format(at(k))} ${k.slice(2, 4)}` : dM.format(at(k))) : dShort.format(at(k)); t.setAttribute('direction', 'rtl'); if (t.getAttribute('text-anchor') === 'end') t.setAttribute('text-anchor', 'start'); svg.append(t); }
    const hit = s('rect', { class: 'hit', x: L + bw * j, y: T, width: bw, height: H - T - B });
    const on = e => { tip.replaceChildren(h('strong', {}, label(k)), has(0) ? h('span', {}, 'App Store: ', n(val(a))) : '', has(1) ? h('span', {}, 'Google Play: ', n(val(g))) : ''); tip.hidden = false; const r = tip.getBoundingClientRect(); tip.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, e.clientX - r.width / 2)) + 'px'; tip.style.top = Math.max(8, e.clientY - r.height - 16) + 'px'; };
    hit.addEventListener('pointermove', on); hit.addEventListener('pointerdown', on); hit.addEventListener('pointerleave', () => { tip.hidden = true; }); svg.append(hit);
  });
  box.append(svg);
  if (hidden) box.append(h('p.muted', {}, `Apple توفر الإجمالي السنوي فقط لـ ${[...new Set(rows.filter(r => r[0].length === 4).map(r => r[0]))].sort().join('، ')}، فتفاصيل شهورها ناقصة هنا. الإجمالي فوق يشملها.`));
  box.append(h('details', {}, h('summary', {}, 'عرض كجدول'), h('div.scroll', {}, table(['الفترة', has(0) && 'App Store', has(1) && 'Google Play', has(0) && has(1) && 'المجموع'].filter(Boolean), [...pts].reverse().map(([k, a, g]) => [label(k), has(0) && n(val(a)), has(1) && n(val(g)), has(0) && has(1) && n(val(a + g))].filter(Boolean))))));
  return box;
}
const table = (hd, body) => h('table', {}, h('thead', {}, h('tr', {}, hd.map(t => h('th', { scope: 'col' }, t)))), h('tbody', {}, body.map(r => h('tr', {}, r.map(c => h('td', {}, c))))));

function countries(rows) {
  const i = col(), m = new Map();
  for (const r of rows) { const v = m.get(r[3]) || [0, 0]; v[r[2]] += r[i]; m.set(r[3], v); }
  const list = [...m].filter(([, v]) => Math.round(v[0]) || Math.round(v[1])).sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]), max = Math.max(1e-9, ...list.flatMap(x => x[1]));
  const box = h('section.box', {}, h('div.bar', {}, h('h2', {}, S.m === 'dl' ? 'التحميلات حسب الدولة' : 'الأرباح حسب الدولة'), h('span.muted', {}, 'عدد الدول: ', n(list.length))));
  if (!list.length) { box.append(h('p.empty', {}, 'ما فيه بيانات في هذه الفترة.')); return box; }
  const side = (v, c, cl) => { const b = h('i.' + cl); b.style.width = `calc((100% - 58px) * ${Math.max(0, v) / max})`; return h('div.s.' + c, {}, n(short(v)), v > 0 ? b : ''); };
  if (S.store !== 'all') { // متجر واحد: قائمة عادية بدل الجهتين
    const st = +S.store, cl = st ? 'g' : 'a';
    box.append(h('div.fly.one', {}, (S.all ? list : list.slice(0, 10)).flatMap(([c, v]) => [h('span.c', {}, cname(D.countries[c])), side(v[st], 'r', cl)])));
  } else
  // الجهة اليمنى App Store، فشريطها يبدأ من المنتصف ويمتد يمينًا
  box.append(h('div.fly', {}, h('span.legend.hd', {}, h('span.k.ka', {}, 'App Store')), h('span'), h('span.legend.hd.l', {}, h('span.k.kg', {}, 'Google Play')),
    (S.all ? list : list.slice(0, 10)).flatMap(([c, v]) => [side(v[0], 'l', 'a'), h('span.c', {}, cname(D.countries[c])), side(v[1], 'r', 'g')])));
  if (list.length > 10) box.append(h('button.link', { type: 'button', 'data-f': 'all', onclick: () => { S.all = !S.all; render(); } }, S.all ? 'عرض أعلى 10 فقط' : `عرض كل الدول`));
  return box;
}

function facts(rows) {
  const apps = S.app < 0 ? D.apps : [D.apps[S.app]], g = rows.filter(r => r[2]), out = [];
  const put = (t, v, x) => out.push(h('div', {}, h('dt', {}, t), h('dd', {}, v, x || '')));
  const hasA = has(0), hasG = has(1);
  const pu = sum(rows, PU), rev = sum(rows, REV), dl = sum(rows, DL);
  put('عمليات الشراء', n(nf.format(pu)));
  if (dl > 0) put('الربح لكل تحميل', n((usd(rev) / dl).toFixed(2)), ' ' + unit());
  const day = new Map(); for (const r of rows) if (r[0].length === 10) day.set(r[0], (day.get(r[0]) || 0) + r[col()]);
  const best = [...day].sort((a, b) => b[1] - a[1])[0];
  if (best?.[1] > 0) put(S.range === 'all' ? 'أفضل يوم خلال سنة' : 'أفضل يوم', n(val(best[1])), h('div.muted', {}, label(best[0])));
  if (hasA) put('إعادة التحميل (App Store)', n(nf.format(sum(rows, RD))));
  put('التحديثات', n(nf.format(sum(rows, UP))));
  if (hasG) { put('إلغاء التثبيت (Google Play)', n(nf.format(sum(g, UN)))); const act = apps.reduce((a, x) => a + (x.act || 0), 0); if (act) put('أجهزة نشطة الآن (أندرويد)', n(nf.format(act))); }
  const ra = apps.filter(a => a.ra), k = ra.reduce((a, x) => a + x.ra[1], 0);
  if (hasA && k) put('تقييم App Store', n((ra.reduce((a, x) => a + x.ra[0] * x.ra[1], 0) / k).toFixed(1) + ' / 5'), h('div.muted', {}, 'من ', n(nf.format(k)), ' تقييم'));
  if (hasG && apps.length === 1 && apps[0].rg) put('تقييم Google Play', n(apps[0].rg.toFixed(1) + ' / 5'));
  return h('section.box', {}, h('h2', {}, 'أرقام أخرى'), h('dl.facts', {}, out));
}

function appsTable(rows) {
  const t = D.apps.map((a, i) => { const r = rows.filter(r => r[1] === i); return { a, i, dA: sum(r.filter(x => !x[2]), DL), dG: sum(r.filter(x => x[2]), DL), rev: sum(r, REV), pu: sum(r, PU) }; })
    .sort((x, y) => S.m === 'dl' ? y.dA + y.dG - x.dA - x.dG : y.rev - x.rev);
  const two = has(0) && has(1), shown = S.store === 'all' ? t : t.filter(x => D.rows.some(r => r[1] === x.i && r[2] === +S.store));
  const star = v => v ? n(v.toFixed(1)) : 'لا يوجد';
  return h('section.box', {}, h('h2', {}, 'التطبيقات'), h('div.scroll', {}, table(['التطبيق', has(0) && (two ? 'تحميلات App Store' : 'التحميلات'), has(1) && (two ? 'تحميلات Google Play' : 'التحميلات'), 'المشتريات', `الأرباح (${unit()})`, has(0) && (two ? 'تقييم App Store' : 'التقييم'), has(1) && (two ? 'تقييم Google Play' : 'التقييم')].filter(Boolean),
    shown.map(x => [h('button', { type: 'button', onclick: () => { S.app = x.i; S.by = ''; render(); scrollTo(0, 0); } }, x.a.name), has(0) && n(nf.format(x.dA)), has(1) && n(nf.format(x.dG)), n(nf.format(x.pu)), n(val(x.rev, 'rev')), has(0) && star(x.a.ra?.[0]), has(1) && star(x.a.rg)].filter(Boolean)))));
}
let rw = innerWidth; addEventListener('resize', () => { if (D && innerWidth !== rw) { rw = innerWidth; render(); } });
start();
