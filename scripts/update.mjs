import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { SafeError, checkPassword, seal, open, request, iso } from './lib.mjs';
import { updateApple, appleRatings } from './apple.mjs';
import { updateGoogle } from './google.mjs';
import { publish } from './publish.mjs';

const env = process.env, today = env.TODAY || iso(new Date());
const say = e => e instanceof SafeError ? e.message : `خطأ غير متوقع: ${e?.name} ${String(e?.stack).split('\n').find(l => l.includes('scripts/'))?.trim() || ''}`;

async function rates(prev) {
  for (const u of (env.FX_URLS || 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json https://latest.currency-api.pages.dev/v1/currencies/usd.min.json').split(' ')) {
    try { const r = await request(u); if (r.ok) { const j = await r.json(); if (j.usd?.sar) return { date: j.date, rates: j.usd }; } } catch {}
  }
  if (prev) return prev;
  throw new SafeError('تعذر جلب أسعار العملات. أعد التشغيل بعد قليل.');
}

async function main() {
  const pass = env.DASHBOARD_PASSWORD;
  if (!pass && !env.APPLE_KEY_ID && !env.GOOGLE_BUCKET && !existsSync('ledger.enc')) return console.log('::notice::لم تُضف الأسرار بعد. سيُنشر الموقع بدون بيانات.');
  checkPassword(pass);
  let L = { v: 1 }, salt;
  if (existsSync('ledger.enc')) {
    const text = readFileSync('ledger.enc', 'utf8');
    try { ({ data: L, salt } = await open(text, pass)); }
    catch {
      try { ({ data: L } = await open(text, env.DASHBOARD_PASSWORD_OLD || '')); console.log('تم تغيير الرقم السري.'); }
      catch { throw new SafeError('الأرشيف مشفّر برقم سري مختلف. ضع الرقم القديم في DASHBOARD_PASSWORD_OLD ثم أعد التشغيل.'); }
    }
  }
  L.apple ||= { day: {}, month: {}, year: {}, apps: {} }; L.google ||= { files: {} }; L.ok ||= {};

  const names = {};
  for (const l of (env.APP_NAMES || '').split('\n')) { const i = l.indexOf('='); if (i > 0) names[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); }

  const status = {}; let failed = false, on = 0;
  const step = async (id, label, keys, fn) => {
    const have = keys.filter(k => env[k]?.trim());
    if (!have.length) { status[id] = { s: 'off' }; console.log(`${label}: غير مربوط، تم التخطي.`); return; }
    on++;
    try {
      if (have.length < keys.length) throw new SafeError(`أسرار ناقصة: ${keys.filter(k => !have.includes(k)).join('، ')}`);
      console.log(`${label}: تم. تقارير جديدة: ${await fn()}`); L.ok[id] = new Date().toISOString(); status[id] = { s: 'ok', at: L.ok[id] };
    } catch (e) { failed = true; status[id] = { s: 'error', at: L.ok[id], msg: say(e) }; console.log(`::error::${label}: ${say(e)}`); }
  };
  await step('a', 'Apple', ['APPLE_ISSUER_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY', 'APPLE_VENDOR_NUMBER'], () => updateApple(env, L.apple, today));
  await step('g', 'Google', ['GOOGLE_SERVICE_ACCOUNT', 'GOOGLE_BUCKET'], () => updateGoogle(env, L.google));
  if (!on) throw new SafeError('ما فيه أي متجر مربوط. أضف أسرار Apple أو Google أولًا.');

  L.fx = await rates(L.fx);
  const fee = env.GOOGLE_FEE ? Number(env.GOOGLE_FEE) : 0.15;
  if (!(fee >= 0 && fee < 1)) throw new SafeError('GOOGLE_FEE لازم يكون بين 0 و 1، مثل 0.15');
  const opt = { today, fee, names, status, fx: L.fx };
  if (Object.keys(L.apple.apps).length) {
    const p = publish(L, opt), t = {};
    for (const r of p.rows) if (r[2] === 0) t[r[3]] = (t[r[3]] || 0) + r[4];
    const top = Object.entries(t).sort((a, b) => b[1] - a[1]).map(([i]) => p.countries[i]).filter(c => c !== 'ZZ').slice(0, 10);
    try { await appleRatings(L.apple, top); } catch { console.log('تعذر تحديث تقييمات Apple، بقيت القيم السابقة.'); }
  }
  const data = publish(L, opt);
  mkdirSync('out', { recursive: true });
  const sealed = await seal(L, pass, salt), env2 = JSON.parse(sealed);
  writeFileSync('out/ledger.enc', sealed);
  writeFileSync('site/data.enc', await seal(data, pass, Buffer.from(env2.salt, 'base64')));
  if (failed) writeFileSync('out/failed', '1');
  console.log('تم تشفير البيانات.');
}
main().catch(e => { console.log(`::error::${say(e)}`); process.exit(1); });
