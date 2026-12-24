import { webcrypto as wc, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync, inflateRawSync } from 'node:zlib';

// رسائل هذا النوع آمنة للطباعة في سجل GitHub (السجل عام إذا كان المستودع عامًا).
export class SafeError extends Error {}

export const ITERATIONS = 1_000_000;

export function checkPassword(p) {
  if (!p) throw new SafeError('السر DASHBOARD_PASSWORD غير موجود.');
  if (/^\d+$/.test(p) ? p.length < 14 : p.length < 12)
    throw new SafeError('الرقم السري قصير: 14 رقمًا على الأقل إذا كان أرقامًا فقط، أو 12 خانة إذا فيه حروف.');
}

async function key(password, salt, iter) {
  const k = await wc.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return wc.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const cache = new Map();
const cachedKey = (p, salt, iter) => {
  const id = `${p}\0${Buffer.from(salt).toString('hex')}\0${iter}`;
  if (!cache.has(id)) cache.set(id, key(p, salt, iter));
  return cache.get(id);
};

export async function seal(obj, password, salt = randomBytes(16)) {
  const iv = randomBytes(12);
  const ct = await wc.subtle.encrypt({ name: 'AES-GCM', iv }, await cachedKey(password, salt, ITERATIONS), gzipSync(JSON.stringify(obj)));
  const b = x => Buffer.from(x).toString('base64');
  return JSON.stringify({ v: 1, iter: ITERATIONS, salt: b(salt), iv: b(iv), ct: b(ct) });
}
export async function open(text, password) {
  const e = JSON.parse(text), b = x => Buffer.from(x, 'base64');
  const pt = await wc.subtle.decrypt({ name: 'AES-GCM', iv: b(e.iv) }, await cachedKey(password, b(e.salt), e.iter), b(e.ct));
  return { data: JSON.parse(gunzipSync(Buffer.from(pt)).toString()), salt: b(e.salt) };
}

export function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  return new TextDecoder().decode(buf);
}

// يقرأ CSV/TSV ويرجع كائنات بمفاتيح موحّدة (حروف صغيرة).
export function parseTable(text, sep = ',') {
  const rows = []; let row = [], f = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"' && sep === ',') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.trim().toLowerCase());
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
export const num = s => { const n = Number(String(s ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
export const pick = (r, ...names) => { for (const n of names) if (r[n] !== undefined && r[n] !== '') return r[n]; return ''; };

export function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new SafeError('ملف مضغوط تالف من Google.');
  const files = []; let p = buf.readUInt32LE(e + 16);
  for (let n = buf.readUInt16LE(e + 10); n > 0; n--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 46, p + 46 + nl), o = buf.readUInt32LE(p + 42);
    const s = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28), raw = buf.subarray(s, s + size);
    files.push({ name, data: method === 8 ? inflateRawSync(raw) : raw });
    p += 46 + nl + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return files;
}

export async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

// إعادة المحاولة عند ضغط الخادم أو انقطاع الشبكة.
export async function request(url, opt = {}) {
  for (let t = 0; ; t++) {
    let res, err;
    try { res = await fetch(url, { ...opt, signal: AbortSignal.timeout(90_000) }); } catch (e) { err = e; }
    if (res && res.status !== 429 && res.status < 500) return res;
    if (t === 4) throw new SafeError(`تعذر الاتصال بالخادم ${new URL(url).host.replace(/^\d.*/, '')} (${res ? res.status : err.name}).`);
    await new Promise(r => setTimeout(r, (process.env.FAST_RETRY ? 5 : 2000) * 2 ** t));
  }
}
export const iso = d => d.toISOString().slice(0, 10);
export const addDays = (s, n) => iso(new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5));
export const daysIn = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
