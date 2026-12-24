import { createPrivateKey, sign } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { SafeError, parseTable, num, pool, request, addDays } from './lib.mjs';

const BASE = process.env.APPLE_BASE || 'https://api.appstoreconnect.apple.com';

const kind = t =>
  /^(1|1F|1T|1E|1EP|1EU|F1)$/.test(t) ? 'd' :   // تحميل أول مرة
  /^3/.test(t) ? 'r' :                          // إعادة تحميل
  /^(7|F7)/.test(t) ? 'u' :                     // تحديث
  /^IA3/.test(t) ? 'x' :                        // استعادة مشتريات
  /^(IA|FI)/.test(t) ? 'p' : 'o';               // شراء داخل التطبيق / حزمة

export async function updateApple(env, L, today) {
  const { APPLE_ISSUER_ID: iss, APPLE_KEY_ID: kid, APPLE_VENDOR_NUMBER: vendor } = env;
  let pk;
  try { pk = createPrivateKey(env.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n').trim()); }
  catch { throw new SafeError('APPLE_PRIVATE_KEY غير صالح: انسخ محتوى ملف ‎.p8 كاملًا مع سطري BEGIN وEND.'); }
  // فحص شكل القيم قبل الاتصال (بدون طباعة أي قيمة)
  {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(iss.trim()))
      throw new SafeError(`APPLE_ISSUER_ID شكله غير صحيح${/^[A-Z0-9]{10}$/.test(iss.trim()) ? ' (يبدو أنه Key ID)' : ''}: لازم يكون 36 خانة مفصولة بشرطات.`);
    if (!/^[A-Z0-9]{10}$/.test(kid.trim()))
      throw new SafeError(`APPLE_KEY_ID شكله غير صحيح${/-/.test(kid) ? ' (يبدو أنه Issuer ID)' : ''}: لازم يكون 10 خانات من حروف كبيرة وأرقام، والموجود ${kid.trim().length}.`);
    if (pk.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new SafeError('APPLE_PRIVATE_KEY ليس مفتاح App Store Connect.');
  }
  let tok, at = 0;
  const auth = () => {
    if (Date.now() - at > 6e5) {
      at = Date.now(); const n = Math.floor(at / 1000), b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
      const h = `${b({ alg: 'ES256', kid: kid.trim(), typ: 'JWT' })}.${b({ iss: iss.trim(), iat: n - 30, exp: n + 1080, aud: 'appstoreconnect-v1' })}`;
      tok = `${h}.${sign('sha256', Buffer.from(h), { key: pk, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    }
    return { Authorization: `Bearer ${tok}` };
  };

  const version = {};
  async function report(freq, date) {
    for (let i = 0; i < 2; i++) {
      const q = new URLSearchParams({ 'filter[frequency]': freq, 'filter[reportDate]': date, 'filter[reportType]': 'SALES',
        'filter[reportSubType]': 'SUMMARY', 'filter[vendorNumber]': vendor.trim(), 'filter[version]': version[freq] || '1_0' });
      const res = await request(`${BASE}/v1/salesReports?${q}`, { headers: { ...auth(), Accept: 'application/a-gzip, application/json' } });
      if (res.ok) return parse(gunzipSync(Buffer.from(await res.arrayBuffer())).toString());
      const e = (await res.json().catch(() => ({}))).errors?.[0] || {}, d = `${e.title || ''} ${e.detail || ''}`;
      if (res.status === 401) throw new SafeError('Apple رفضت المفتاح (401): شكل القيم سليم لكنها غير متطابقة. تأكد أن ملف ‎.p8 هو ملف نفس الـ Key ID، وأن المفتاح من Team Keys وحالته Active.');
      if (res.status === 403) throw new SafeError('Apple منعت الوصول (403): دور المفتاح لازم يكون Sales أو Finance أو Admin، وتأكد من قبول الاتفاقيات الجديدة.');
      if (/vendor/i.test(d)) throw new SafeError('رقم المورّد APPLE_VENDOR_NUMBER غير صحيح.');
      const v = /version/i.test(d) && d.match(/\b1_\d+\b/g)?.pop();
      if (v && v !== version[freq]) { version[freq] = v; continue; }
      if (/no sales/i.test(d)) return [];
      if (res.status === 404 || /not (yet )?available|unavailable|no longer/i.test(d)) return null;
      throw new SafeError(`Apple رجّعت خطأ ${res.status} لتقرير ${freq}.`);
    }
    return null;
  }
  function parse(text) {
    const m = new Map();
    for (const r of parseTable(text, '\t')) {
      const k = kind(r['product type identifier']); if (k === 'x') continue;
      const id = r['apple identifier'], parent = k === 'p' ? r['parent identifier'] : '';
      if (k !== 'p' && id) L.apps[id] = { ...L.apps[id], name: r.title, sku: r.sku };
      const units = num(r.units), money = units * num(r['developer proceeds']);
      const cur = money ? r['currency of proceeds'] : '';
      const key = [id, parent, k, r['country code'], cur].join('\t'), a = m.get(key) || [0, 0];
      a[0] += units; a[1] += money; m.set(key, a);
    }
    return [...m].map(([k, a]) => [...k.split('\t'), a[0], +a[1].toFixed(4)]);
  }

  const y = +today.slice(0, 4), jobs = [];
  // اليومي والشهري عند Apple سنة واحدة فقط، والسنوي عشر سنوات. كل ما نجلبه نحفظه للأبد.
  for (let i = 1; i <= 360; i++) { const d = addDays(today, -i); if (!L.day[d]) jobs.push(['DAILY', d, L.day, i > 3]); }
  for (let i = 1; i <= 12; i++) { const m = new Date(Date.UTC(y, +today.slice(5, 7) - 1 - i, 1)).toISOString().slice(0, 7); if (!L.month[m]) jobs.push(['MONTHLY', m, L.month, i > 1]); }
  for (let i = 1; i <= 10; i++) if (!L.year[y - i]) jobs.push(['YEARLY', String(y - i), L.year, i > 1]);
  const first = jobs.shift(); let n = 0;
  const run = async ([f, d, store, settled]) => { const r = await report(f, d); if (r && (r.length || settled)) { store[d] = r; n++; } };
  if (first) await run(first); // يكشف أخطاء الإعداد قبل بقية الطلبات
  await pool(jobs, 4, run);

  // معرّف الحزمة لدمج نفس التطبيق بين المتجرين (اختياري؛ بعض الأدوار لا تسمح به)
  let url = `${BASE}/v1/apps?limit=200&fields[apps]=name,bundleId,sku`;
  while (url) {
    const res = await request(url, { headers: auth() }); if (!res.ok) break;
    const j = await res.json();
    for (const a of j.data) L.apps[a.id] = { ...L.apps[a.id], name: a.attributes.name, sku: a.attributes.sku, bundle: a.attributes.bundleId };
    url = j.links?.next;
  }
  return n;
}

// التقييم من واجهة iTunes العامة، موزونًا بعدد المقيّمين في أهم الدول.
export async function appleRatings(L, countries) {
  const ids = Object.keys(L.apps); if (!ids.length) return;
  const acc = {};
  for (const c of countries) for (let i = 0; i < ids.length; i += 50) {
    const res = await request(`${process.env.ITUNES_BASE || 'https://itunes.apple.com'}/lookup?id=${ids.slice(i, i + 50)}&country=${c.toLowerCase()}`);
    if (!res.ok) continue;
    for (const r of (await res.json()).results || []) {
      const a = acc[r.trackId] ||= [0, 0], k = r.userRatingCount || 0;
      a[0] += k; a[1] += k * (r.averageUserRating || 0);
      const app = L.apps[r.trackId]; if (app) { app.bundle ||= r.bundleId; if (r.releaseDate) app.since = r.releaseDate.slice(0, 10); }
    }
  }
  for (const [id, [k, s]] of Object.entries(acc)) if (k && L.apps[id]) L.apps[id].rating = [+(s / k).toFixed(2), k];
}
