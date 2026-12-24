import { createSign } from 'node:crypto';
import { SafeError, parseTable, decodeText, unzip, num, pick, pool, request } from './lib.mjs';

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function day(s) { // "Nov 30, 2016" أو "30 Nov 2016" أو "2016-11-30"
  if (/^\d{4}-\d\d-\d\d/.test(s)) return s.slice(0, 10);
  const mo = MON[s.match(/[a-z]{3}/i)?.[0].toLowerCase()], y = s.match(/\d{4}/)?.[0], d = s.match(/\b\d{1,2}\b/)?.[0];
  return mo && y && d ? `${y}-${String(mo).padStart(2, '0')}-${d.padStart(2, '0')}` : '';
}
function group(rows) { // يجمع الصفوف: آخر عمودين عدد ومبلغ
  const m = new Map();
  for (const r of rows) { const k = r.slice(0, -2).join('\t'), a = m.get(k) || [0, 0]; a[0] += r.at(-2); a[1] += r.at(-1); m.set(k, a); }
  return [...m].map(([k, a]) => [...k.split('\t'), a[0], +a[1].toFixed(4)]);
}

const TYPES = [
  { re: /^stats\/installs\/installs_(.+)_(\d{6})_(country|overview)\.csv$/, prefix: 'stats/installs/', parse: t => parseTable(t).map(r => [
    r.date, pick(r, 'country').toUpperCase(), num(pick(r, 'daily user installs')), num(pick(r, 'daily user uninstalls')),
    num(pick(r, 'daily device upgrades')), num(pick(r, 'active device installs', 'installs on active devices', 'current device installs'))]) },
  { re: /^stats\/ratings\/ratings_(.+)_(\d{6})_(overview)\.csv$/, prefix: 'stats/ratings/', parse: t => {
    const r = parseTable(t).filter(r => num(r['total average rating'])).sort((a, b) => a.date < b.date ? -1 : 1).at(-1);
    return r ? num(r['total average rating']) : 0; } },
  { re: /^earnings\/earnings_()(\d{6}).*\.zip$/, prefix: 'earnings/', zip: 1, parse: t => group(parseTable(t).map(r => [
    day(r['transaction date']), pick(r, 'package id', 'product id'), pick(r, 'buyer country').toUpperCase(), r['merchant currency'],
    /^charge$/i.test(r['transaction type']) ? 1 : 0, num(r['amount (merchant currency)'])])) },
  { re: /^sales\/salesreport_()(\d{6}).*\.zip$/, prefix: 'sales/', zip: 1, parse: t => group(parseTable(t).map(r => {
    const back = /refund/i.test(r['financial status']), v = Math.abs(num(r['item price']));
    return [day(r['order charged date']), pick(r, 'package id', 'product id'), pick(r, 'country of buyer').toUpperCase(), r['currency of sale'], back ? 0 : 1, back ? -v : v]; })) },
];

export async function updateGoogle(env, L) {
  let sa;
  try { sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT); if (!sa.private_key || !sa.client_email) throw 0; }
  catch { throw new SafeError('GOOGLE_SERVICE_ACCOUNT غير صالح: الصق محتوى ملف JSON كاملًا.'); }
  const bucket = env.GOOGLE_BUCKET.trim().replace(/^gs:\/\//, '').split('/')[0];
  const n = Math.floor(Date.now() / 1000), b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const tokenUrl = process.env.GOOGLE_TOKEN || 'https://oauth2.googleapis.com/token';
  const h = `${b({ alg: 'RS256', typ: 'JWT' })}.${b({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/devstorage.read_only', aud: 'https://oauth2.googleapis.com/token', iat: n - 30, exp: n + 3500 })}`;
  let sig; try { sig = createSign('RSA-SHA256').update(h).sign(sa.private_key, 'base64url'); } catch { throw new SafeError('المفتاح الخاص داخل GOOGLE_SERVICE_ACCOUNT تالف.'); }
  const tr = await request(tokenUrl, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${h}.${sig}` }) });
  if (!tr.ok) throw new SafeError(`Google رفضت حساب الخدمة (${tr.status}): أنشئ مفتاح JSON جديد.`);
  const headers = { Authorization: `Bearer ${(await tr.json()).access_token}` };
  const base = `${process.env.GOOGLE_BASE || 'https://storage.googleapis.com'}/storage/v1/b/${encodeURIComponent(bucket)}/o`;

  let changed = 0, denied = 0; const jobs = [];
  for (const T of TYPES) {
    let page = '';
    do {
      const res = await request(`${base}?${new URLSearchParams({ prefix: T.prefix, fields: 'nextPageToken,items(name,generation)', ...(page && { pageToken: page }) })}`, { headers });
      if (res.status === 404) throw new SafeError('GOOGLE_BUCKET غير موجود: انسخه من صفحة Download reports في Play Console.');
      if (res.status === 401 || res.status === 403) { denied++; break; }
      if (!res.ok) throw new SafeError(`Google رجّعت خطأ ${res.status}.`);
      const j = await res.json(); page = j.nextPageToken || '';
      for (const it of j.items || []) if (T.re.test(it.name) && L.files[it.name]?.gen !== it.generation) jobs.push([T, it]);
    } while (page);
  }
  if (denied === TYPES.length) throw new SafeError('Google منعت الوصول (403): أعط حساب الخدمة صلاحيات العرض العامة في Play Console، وقد تأخذ حتى 24 ساعة لتتفعّل.');
  await pool(jobs, 8, async ([T, it]) => {
    const res = await request(`${base}/${encodeURIComponent(it.name)}?alt=media`, { headers });
    if (!res.ok) throw new SafeError(`تعذر تنزيل تقرير من Google (${res.status}).`);
    const buf = Buffer.from(await res.arrayBuffer());
    const data = T.zip ? unzip(buf).filter(f => /\.csv$/i.test(f.name)).flatMap(f => T.parse(decodeText(f.data))) : T.parse(decodeText(buf));
    L.files[it.name] = { gen: it.generation, data }; changed++;
  });
  if (denied) throw Object.assign(new SafeError('بعض تقارير Google ممنوعة (403): فعّل "View app information" و"View financial data" على مستوى الحساب.'), { partial: true });
  return changed;
}

export function* googleFiles(L) {
  for (const [name, f] of Object.entries(L.files)) for (const T of TYPES) {
    const m = name.match(T.re); if (m) { yield { type: T.prefix, pkg: m[1], month: `${m[2].slice(0, 4)}-${m[2].slice(4)}`, dim: m[3], data: f.data }; break; }
  }
}
