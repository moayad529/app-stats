// اختبار كامل بخوادم وهمية تحاكي Apple وGoogle: node test/run.mjs
import http from 'node:http'; import assert from 'node:assert/strict'; import { spawn } from 'node:child_process';
import { generateKeyPairSync, createPublicKey, verify } from 'node:crypto'; import { gzipSync, deflateRawSync } from 'node:zlib';
import { mkdtempSync, cpSync, readFileSync, copyFileSync, existsSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { open } from '../scripts/lib.mjs';

const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }), rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = k => k.export({ type: 'pkcs8', format: 'pem' });
const H = 'Provider\tProvider Country\tSKU\tDeveloper\tTitle\tVersion\tProduct Type Identifier\tUnits\tDeveloper Proceeds\tBegin Date\tEnd Date\tCustomer Currency\tCountry Code\tCurrency of Proceeds\tApple Identifier\tCustomer Price\tPromo Code\tParent Identifier';
const row = (sku, title, type, units, pro, cc, cur, id, parent = ' ') => ['APPLE', 'US', sku, 'Me', title, '1.0', type, units, pro, '', '', cur, cc, cur, id, 0, ' ', parent].join('\t');
const rep = (d, p) => [H, row('s1', 'حروف "تجربة"', '1F', d, 0, 'SA', 'SAR', '111'), row('s1', 'حروف', '7F', 5, 0, 'SA', 'SAR', '111'), row('s1', 'حروف', '3F', 2, 0, 'SA', 'SAR', '111'), row('iap', 'iap.pro', 'IAY', p, 7.5, 'SA', 'SAR', '222', 's1'), row('iap', 'iap.pro', 'IA3', 9, 0, 'SA', 'SAR', '222', 's1')].join('\n') + '\n';
const u16 = t => Buffer.concat([Buffer.from([255, 254]), Buffer.from(t, 'utf16le')]);
function zip(name, text) {
  const n = Buffer.from(name), d = Buffer.from(text), c = deflateRawSync(d), l = Buffer.alloc(30), z = Buffer.alloc(46), e = Buffer.alloc(22);
  l.writeUInt32LE(0x04034b50); l.writeUInt16LE(8, 8); l.writeUInt32LE(c.length, 18); l.writeUInt16LE(n.length, 26);
  z.writeUInt32LE(0x02014b50); z.writeUInt16LE(8, 10); z.writeUInt32LE(c.length, 20); z.writeUInt32LE(d.length, 24); z.writeUInt16LE(n.length, 28);
  e.writeUInt32LE(0x06054b50); e.writeUInt16LE(1, 10); e.writeUInt32LE(46 + n.length, 12); e.writeUInt32LE(30 + n.length + c.length, 16);
  return Buffer.concat([l, n, c, z, n, e]);
}
const inst = (dim, rows) => u16(`Date,Package Name,${dim}Daily Device Installs,Daily Device Uninstalls,Daily Device Upgrades,Total User Installs,Daily User Installs,Daily User Uninstalls,Active Device Installs\n${rows}\n`);
const files = {
  'stats/installs/installs_com.me.huroof_202611_country.csv': inst('Country,', '2026-11-01,com.me.huroof,SA,9,1,4,0,8,1,50\n2026-11-01,com.me.huroof,EG,3,0,0,0,3,0,20'),
  'stats/installs/installs_com.me.huroof_202611_overview.csv': inst('', '2026-11-01,com.me.huroof,14,1,4,0,13,1,75'),
  'stats/installs/installs_com.me.huroof_202611_device.csv': u16('x'),
  'stats/ratings/ratings_com.me.huroof_202611_overview.csv': u16('Date,Package Name,Daily Average Rating,Total Average Rating\n2026-11-01,com.me.huroof,NA,4.10\n2026-11-02,com.me.huroof,5,4.25\n'),
  'earnings/earnings_202611_123-4.zip': zip('PlayApps_202611.csv', 'Description,Transaction Date,Transaction Type,Product Title,Package ID,Buyer Country,Merchant Currency,Amount (Merchant Currency)\nGPA.1,"Nov 3, 2026",Charge,"a, b",com.me.huroof,SA,USD,"1,000.00"\nGPA.1,3 Nov 2026,Google fee,x,com.me.huroof,SA,USD,-150.00\n'),
  'sales/salesreport_202611.zip': zip('s.csv', 'Order Charged Date,Financial Status,Package ID,Currency of Sale,Item Price,Country of Buyer\n2026-11-03,Charged,com.me.huroof,USD,999999,SA\n'),
  'sales/salesreport_202612.zip': zip('s.csv', 'Order Charged Date,Financial Status,Package ID,Currency of Sale,Item Price,Country of Buyer\n2026-12-03,Charged,com.me.huroof,SAR,37.50,SA\n2026-12-04,Charged,com.me.huroof,SAR,37.50,SA\n2026-12-05,Refund,com.me.huroof,SAR,37.50,SA\n'),
};
let hits = 0, appleDown = false;
const srv = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), f = k => u.searchParams.get(`filter[${k}]`), json = (o, c = 200) => { r.statusCode = c; r.end(JSON.stringify(o)); };
  const err = (c, d) => json({ errors: [{ detail: d }] }, c);
  if (u.pathname === '/v1/salesReports') {
    hits++; if (appleDown) return err(401, 'bad');
    const [h, p, sg] = q.headers.authorization.slice(7).split('.');
    assert(verify('sha256', Buffer.from(`${h}.${p}`), { key: createPublicKey(ec.privateKey), dsaEncoding: 'ieee-p1363' }, Buffer.from(sg, 'base64url')));
    const d = f('reportDate'), fr = f('frequency'); if (hits % 97 === 0) { r.statusCode = 429; return r.end(); }
    if (fr === 'DAILY' && f('version') === '1_0') return err(400, 'The version parameter you have specified is invalid. The latest version for this report is 1_1.');
    if (fr === 'DAILY') return d >= '2026-12-23' ? err(404, 'Report is not available yet.') : d < '2026-01-10' ? err(404, 'There were no sales for the date specified.') : r.end(gzipSync(rep(10, 1)));
    if (fr === 'MONTHLY') return d === '2025-12' ? r.end(gzipSync(rep(500, 20))) : r.end(gzipSync(rep(310, 31)));
    return d === '2025' ? r.end(gzipSync(rep(5000, 100))) : d === '2024' ? r.end(gzipSync(rep(2000, 0))) : err(404, 'There were no sales for the date specified.');
  }
  if (u.pathname === '/v1/apps') return err(403, 'no');
  if (u.pathname === '/lookup') return json({ results: [{ trackId: 111, bundleId: 'com.me.huroof', userRatingCount: 10, averageUserRating: 4.5, releaseDate: '2024-02-01T00:00:00Z' }] });
  if (u.pathname === '/token') return json({ access_token: 't' });
  if (u.pathname === '/fx') return json({ date: '2026-12-24', usd: { sar: 3.75, usd: 1 } });
  if (u.pathname === '/storage/v1/b/pubsite_prod_rev_1/o') return json({ items: Object.keys(files).filter(n => n.startsWith(u.searchParams.get('prefix'))).map(name => ({ name, generation: '1' })) });
  const n = decodeURIComponent(u.pathname.split('/o/')[1] || ''); if (files[n]) return r.end(files[n]);
  r.statusCode = 404; r.end();
}).listen(0);
await new Promise(r => srv.once('listening', r));
const B = `http://127.0.0.1:${srv.address().port}`, dir = mkdtempSync(join(tmpdir(), 'as-')), PASS = 'test-password-123';
cpSync('scripts', join(dir, 'scripts'), { recursive: true }); cpSync('site', join(dir, 'site'), { recursive: true });
const base = { PATH: process.env.PATH, TODAY: '2026-12-24', FAST_RETRY: '1', APPLE_BASE: B, ITUNES_BASE: B, GOOGLE_BASE: B, GOOGLE_TOKEN: B + '/token', FX_URLS: B + '/fx', DASHBOARD_PASSWORD: PASS,
  APPLE_ISSUER_ID: '00000000-1111-2222-3333-444444444444', APPLE_KEY_ID: 'ABCDE12345', APPLE_VENDOR_NUMBER: '8', APPLE_PRIVATE_KEY: pem(ec.privateKey), GOOGLE_BUCKET: 'gs://pubsite_prod_rev_1/stats/', GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'secret@x', private_key: pem(rsa.privateKey) }) };
const run = env => new Promise(r => { let o = ''; const p = spawn('node', ['scripts/update.mjs'], { cwd: dir, env: { ...base, ...env } }); p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d); p.on('close', code => r({ code, o })); });
const read = async (p = PASS) => (await open(readFileSync(join(dir, 'site/data.enc'), 'utf8'), p)).data;
const tot = (d, st, i, pre = '') => +d.rows.filter(r => r[2] === st && r[0].startsWith(pre)).reduce((a, r) => a + r[i], 0).toFixed(2);

let R = await run(); console.log(R.o); assert.equal(R.code, 0); let d = await read();
assert.equal(d.apps.length, 1, 'دمج نفس التطبيق من المتجرين'); assert.equal(d.apps[0].rg, 4.25); assert.deepEqual(d.apps[0].ra, [4.5, 10]);
assert.equal(tot(d, 0, 4, '2024'), 2000); assert.equal(tot(d, 0, 4, '2025'), 5000, 'السنوي لا يتكرر مع الشهري'); assert.equal(tot(d, 0, 4, '2025-12'), 500);
assert.equal(tot(d, 0, 4, '2026-01'), 220, 'الأيام الكاملة أدق من الشهري... يناير كامل'); assert.equal(tot(d, 0, 4, '2026-12'), 220);
assert.equal(tot(d, 0, 8, '2025'), 200); assert.equal(tot(d, 0, 7, '2025'), 100);
assert.equal(tot(d, 1, 4), 13, 'تحميلات بلا دولة محسوبة'); assert.equal(tot(d, 1, 8, '2026-11'), 850, 'الأرباح النهائية تلغي التقديرية'); assert.equal(tot(d, 1, 8, '2026-12'), 8.5); assert.deepEqual(d.est, ['2026-12']);
assert.equal(d.apps[0].act, 75); assert(!/secret@x|حروف|huroof|pubsite/.test(R.o), 'السجل لا يكشف بيانات');
{ // دمج بالاسم: نفس الاسم يندمج، والاسم القريب لا يندمج، وتطبيقان في المتجر نفسه لا يندمجان
  const { publish } = await import('../scripts/publish.mjs');
  const inst = (pkg, n) => [`stats/installs/installs_${pkg}_202611_country.csv`, { gen: '1', data: [['2026-11-01', 'SA', n, 0, 0, 0]] }];
  const L = { apple: { day: { '2026-11-01': [['1', '', 'd', 'SA', '', 10, 0], ['2', '', 'd', 'SA', '', 20, 0]] }, month: {}, year: {}, apps: { 1: { name: 'سباقكم', bundle: 'a.one', rating: [4.6, 9] }, 2: { name: 'سباقكم المختلف', bundle: 'a.two' } } },
    google: { files: Object.fromEntries([inst('g.one', 5), inst('g.three', 7)]) } };
  const p = publish(L, { today: '2026-12-24', fee: .15, names: { 'g.one': 'سباقكم ', 'g.three': 'سباقكم التنافسي' }, status: {}, fx: { rates: { sar: 3.75 } } });
  assert.deepEqual(p.apps.map(a => a.name.trim()).sort(), ['سباقكم', 'سباقكم التنافسي', 'سباقكم المختلف'].sort());
  const i = p.apps.findIndex(a => a.ra); assert.deepEqual(p.rows.filter(r => r[1] === i).map(r => [r[2], r[4]]).sort(), [[0, 10], [1, 5]]);
  assert.equal(p.rows.reduce((a, r) => a + r[4], 0), 42);
}
const next = () => copyFileSync(join(dir, 'out/ledger.enc'), join(dir, 'ledger.enc'));
next(); hits = 0; R = await run(); assert(hits < 25, 'لا يعيد جلب القديم: ' + hits); assert.deepEqual((await read()).rows, d.rows);
next(); R = await run({ DASHBOARD_PASSWORD: 'another-password-9' }); assert.equal(R.code, 1); assert.match(R.o, /DASHBOARD_PASSWORD_OLD/);
R = await run({ DASHBOARD_PASSWORD: 'another-password-9', DASHBOARD_PASSWORD_OLD: PASS }); assert.equal(R.code, 0); assert.deepEqual((await read('another-password-9')).rows, d.rows);
appleDown = true; R = await run(); assert.equal(R.code, 0); assert(existsSync(join(dir, 'out/failed'))); d = await read(); assert.equal(d.status.a.s, 'error'); assert.equal(tot(d, 0, 4, '2025'), 5000, 'تعطل متجر لا يحذف بياناته');
R = await run({ APPLE_KEY_ID: '00000000-1111-2222-3333-444444444444' }); assert.match(R.o, /يبدو أنه Issuer ID/);
R = await run({ DASHBOARD_PASSWORD: '123456' }); assert.equal(R.code, 1);
if (process.env.KEEP) { appleDown = false; await run(); cpSync(join(dir, 'site'), process.env.KEEP, { recursive: true }); }
console.log('كل الاختبارات نجحت'); srv.close();
