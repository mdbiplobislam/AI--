'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), dns = require('node:dns/promises'), net = require('node:net');
const D = require('./lib/db'), O = require('./lib/orders'), C = require('./lib/channels'), AI = require('./lib/ai');
const { all, get, run, now, DAY } = D, { fail } = O;
const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');

/* ---------- First run ---------- */
if (!get("SELECT 1 FROM users WHERE role='super'")) {
  const pass = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  run("INSERT INTO users(username,pass,name,role,created) VALUES('admin',?,'Admin','super',?)", D.hashPass(pass), now());
  if (!process.env.ADMIN_PASSWORD) { fs.writeFileSync(path.join(D.DATA_DIR, 'first-login.txt'), `username: admin\npassword: ${pass}\n`, { mode: 0o600 }); console.log(`\nFirst login  username: admin  password: ${pass}\n`); }
  const id = Number(run("INSERT INTO shops(slug,name,type,plan,trial,expires_at,settings,created) VALUES('demo','নমুনা ফ্যাশন হাউস','পোশাক','enterprise',0,?,?,?)", now() + 3650 * DAY, JSON.stringify({ policy: 'পণ্য হাতে পেয়ে টাকা দেওয়া যায়। সাইজ না মিললে ৩ দিনের মধ্যে বদলানো যায়।' }), now()).lastInsertRowid);
  [['নীল কটন পাঞ্জাবি', 'nil neel blue panjabi punjabi', 1250, 18, 'M, L, XL', 'নরম কটন কাপড়, সামনে হালকা সুতার কাজ', '/demo/panjabi.svg'], ['জামদানি শাড়ি', 'jamdani saree sari shari', 3400, 6, '', 'হাতে বোনা জামদানি নকশা, সাথে ব্লাউজ পিস', '/demo/saree.svg'], ['লেদার ওয়ালেট', 'leather wallet manibag moneybag মানিব্যাগ', 850, 25, 'কালো, বাদামি', 'আসল চামড়া, ৬টি কার্ড রাখার ঘর', '/demo/wallet.svg'], ['ক্যানভাস টোট ব্যাগ', 'canvas tote bag', 550, 4, '', 'মোটা ক্যানভাস, ভেতরে চেইন পকেট', '/demo/tote.svg']]
    .forEach(p => run('INSERT INTO products(shop_id,name,keywords,price,stock,variants,description,image) VALUES(?,?,?,?,?,?,?,?)', id, ...p));
  run('INSERT INTO faqs(shop_id,q,a) VALUES(?,?,?)', id, 'সাইজ না মিললে বদলানো যাবে?', 'জি, ৩ দিনের মধ্যে অব্যবহৃত অবস্থায় সাইজ বদলানো যায়।');
  run('INSERT INTO faqs(shop_id,q,a) VALUES(?,?,?)', id, 'ক্যাশ অন ডেলিভারি আছে?', 'জি, সারা দেশে ক্যাশ অন ডেলিভারি আছে।');
}

/* ---------- HTTP helpers ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function send(res, code, body, type = 'application/json; charset=utf-8', head = {}) { res.writeHead(code, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cache-Control': 'no-store', ...head }); res.end(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body)); }
function file(res, root, name, cache = 'public, max-age=3600') {
  const f = path.resolve(root, '.' + path.sep + name); if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, 'Not found', 'text/plain');
  const html = f.endsWith('.html');
  send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream', html ? { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" } : { 'Cache-Control': cache });
}
function body(req, max = 5e6) { return new Promise((ok, no) => { const a = []; let n = 0; req.on('data', c => { n += c.length; if (n > max) { no(Object.assign(new Error('ফাইল অনেক বড়'), { user: true })); req.destroy(); } else a.push(c); }); req.on('end', () => ok(Buffer.concat(a))); req.on('error', no); }); }
const ipOf = req => process.env.TRUST_PROXY === '0' ? req.socket.remoteAddress : (String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress);
const hits = new Map();
function limit(key, max, ms) { const t = now(), a = (hits.get(key) || []).filter(x => t - x < ms); if (a.length >= max) fail('অনেকবার চেষ্টা হয়েছে, কিছুক্ষণ পরে আবার করুন'); a.push(t); hits.set(key, a); }
setInterval(() => { for (const [k, a] of hits) if (now() - a.at(-1) > 36e5) hits.delete(k); }, 6e5).unref();
const originOf = req => process.env.PUBLIC_URL?.replace(/\/+$/, '') || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;

/* ---------- Sessions and roles ---------- */
const RIGHTS = { viewer: ['read'], staff: ['read', 'orders', 'chat'], manager: ['read', 'orders', 'chat', 'catalog'], owner: ['read', 'orders', 'chat', 'catalog', 'admin'], super: ['read', 'orders', 'chat', 'catalog', 'admin'] };
function session(req) {
  const t = /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1]; if (!t) return null;
  return get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', D.sha(t), now());
}
const cookie = (req, v, age) => `sid=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${originOf(req).startsWith('https') ? '; Secure' : ''}`;
const DUMMY = D.hashPass('x');
const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const S = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const int = (v, lo = 0, hi = 1e8) => { const n = Math.round(Number(D.enDigits(v))); if (!Number.isFinite(n) || n < lo || n > hi) fail('সংখ্যাটি সঠিক নয়'); return n; };
const img = v => { v = S(v, 600); return !v || /^\/(uploads|demo)\/[\w.-]+$/.test(v) || /^https:\/\//.test(v) ? v : fail('ছবির লিংক https দিয়ে শুরু হতে হবে'); };

/* ---------- Safe fetch for shop-entered site addresses ---------- */
function privateIp(ip) {
  if (net.isIPv6(ip)) { const l = ip.toLowerCase(); const m = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); return m ? privateIp(m[1]) : !/^[23]/.test(l); }
  const [a, b] = ip.split('.').map(Number); return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b > 15 && b < 32) || (a === 192 && b === 168) || (a === 100 && b > 63 && b < 128);
}
async function safeFetch(url, headers = {}, hop = 0) {
  const u = new URL(url); if (u.protocol !== 'https:' || (u.port && u.port !== '443') || hop > 3) fail('শুধু https ওয়েবসাইট দেওয়া যাবে');
  const ips = await dns.lookup(u.hostname, { all: true }).catch(() => fail('ওয়েবসাইটটি পাওয়া যায়নি')); if (ips.some(i => privateIp(i.address))) fail('এই ঠিকানা ব্যবহার করা যাবে না');
  const r = await fetch(u, { headers, redirect: 'manual', signal: AbortSignal.timeout(25000) });
  if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { const n = new URL(r.headers.get('location'), u); return safeFetch(n.href, n.host === u.host ? headers : {}, hop + 1); }
  if (!r.ok) fail('ওয়েবসাইট উত্তর দেয়নি (HTTP ' + r.status + ')'); return r.json().catch(() => fail('ওয়েবসাইট থেকে সঠিক তথ্য আসেনি'));
}
function saveImported(shop, list) {
  let n = 0; const max = D.plan(shop).products;
  for (const p of list) {
    const old = get('SELECT id FROM products WHERE shop_id=? AND ext_id=?', shop.id, p.ext);
    const v = [S(p.name, 150), Math.round(p.price) || 0, Math.max(0, Math.round(p.stock) || 0), S(p.variants, 300), S(String(p.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '), 500), /^https:\/\//.test(p.image || '') ? p.image : ''];
    if (!v[0] || !v[1]) continue;
    if (old) run('UPDATE products SET name=?,price=?,stock=?,variants=?,description=?,image=? WHERE id=?', ...v, old.id);
    else { if (get('SELECT COUNT(*) n FROM products WHERE shop_id=?', shop.id).n >= max) break; run('INSERT INTO products(name,price,stock,variants,description,image,shop_id,ext_id) VALUES(?,?,?,?,?,?,?,?)', ...v, shop.id, p.ext); }
    n++;
  }
  return n;
}
const csv = rows => '\ufeff' + rows.map(r => r.map(c => { c = String(c ?? ''); if (/^[=+\-@\t]/.test(c)) c = "'" + c; return `"${c.replace(/"/g, '""')}"`; }).join(',')).join('\r\n');

/* ---------- Shop API: [right needed, handler(shop, input, ctx)] ---------- */
const REPORT_OK = "status NOT IN ('cancelled','returned')";
function report(shop, days) {
  const from = now() - days * DAY, rows = all(`SELECT * FROM orders WHERE shop_id=? AND created>?`, shop.id, from), good = rows.filter(o => !['cancelled', 'returned'].includes(o.status));
  const by = (f, l = good) => { const m = {}; l.forEach(o => { const k = f(o); if (k) { m[k] ||= { n: 0, total: 0 }; m[k].n++; m[k].total += o.total; } }); return Object.entries(m).map(([k, v]) => ({ k, ...v })).sort((a, b) => b.total - a.total); };
  const prod = {}; good.forEach(o => JSON.parse(o.items).forEach(i => { prod[i.name] ||= { k: i.name, n: 0, total: 0 }; prod[i.name].n += i.qty; prod[i.name].total += i.qty * i.price; }));
  const daily = []; for (let i = days - 1; i >= 0; i--) { const k = D.dayKey(now() - i * DAY), l = good.filter(o => D.dayKey(o.created) === k); daily.push({ k, n: l.length, total: l.reduce((a, o) => a + o.total, 0) }); }
  return { orders: rows.length, sales: good.reduce((a, o) => a + o.total, 0), delivered: rows.filter(o => o.status === 'delivered').length, returned: rows.filter(o => o.status === 'returned').length, chats: get('SELECT COALESCE(SUM(n),0) n FROM usage WHERE shop_id=? AND day>=?', shop.id, D.dayKey(from)).n, products: Object.values(prod).sort((a, b) => b.total - a.total).slice(0, 6), channels: by(o => o.channel), ads: by(o => o.ad_ref), daily };
}
const pubOrder = (shop, o) => ({ ...o, items: JSON.parse(o.items), risk: O.risk(shop.id, o.phone), trx_dup: o.trxid ? get('SELECT COUNT(*) n FROM orders WHERE shop_id=? AND trxid=?', shop.id, o.trxid).n > 1 : false });
const API = {
  home: ['read', shop => ({ report: report(shop, 7), today: report(shop, 1), usage: C.usage(shop), waiting: get("SELECT COUNT(*) n FROM orders WHERE shop_id=? AND status='new'", shop.id).n, human: get("SELECT COUNT(*) n FROM convs WHERE shop_id=? AND needs_human=1 AND channel NOT IN('test','demo')", shop.id).n, learn: get('SELECT COUNT(*) n FROM unanswered WHERE shop_id=?', shop.id).n, low: all('SELECT name,stock FROM products WHERE shop_id=? AND active=1 AND stock<=5 ORDER BY stock LIMIT 8', shop.id), products: get('SELECT COUNT(*) n FROM products WHERE shop_id=?', shop.id).n, connected: !!(shop.fb_page || shop.wa_id || D.shopSecrets(shop).tg_token), delivery_ready: !!D.parse(shop.settings, {}).delivery })],
  convs: ['read', (shop, i) => all(`SELECT id,channel,name,ai_on,needs_human,reason,unread,last_text,last_at FROM convs WHERE shop_id=? AND channel NOT IN('test','demo') ${i.human ? 'AND needs_human=1' : ''} ORDER BY last_at DESC LIMIT 100`, shop.id)],
  conv: ['read', (shop, i) => { const c = get('SELECT * FROM convs WHERE id=? AND shop_id=?', int(i.id), shop.id); if (!c) fail('চ্যাট পাওয়া যায়নি'); run('UPDATE convs SET unread=0 WHERE id=?', c.id); return { conv: { id: c.id, channel: c.channel, name: c.name, ai_on: c.ai_on, needs_human: c.needs_human, reason: c.reason }, customer: c.customer_id ? get('SELECT * FROM customers WHERE id=? AND shop_id=?', c.customer_id, shop.id) : null, messages: all('SELECT * FROM (SELECT id,who,text,media,failed,created FROM messages WHERE conv_id=? ORDER BY id DESC LIMIT 100) ORDER BY id', c.id) }; }],
  say: ['chat', async (shop, i) => { const c = get('SELECT * FROM convs WHERE id=? AND shop_id=?', int(i.id), shop.id), t = S(i.text, 2000); if (!c || !t) fail('মেসেজ লিখুন'); if (c.channel === 'comment') fail('কমেন্টের উত্তর Facebook থেকে দিন'); run("UPDATE convs SET ai_on=0, needs_human=0, reason='' WHERE id=?", c.id); return C.say(shop, c, t, 'human'); }],
  conv_ai: ['chat', (shop, i) => { run("UPDATE convs SET ai_on=?, needs_human=0, reason='' WHERE id=? AND shop_id=?", i.on ? 1 : 0, int(i.id), shop.id); return { ok: 1 }; }],
  test_chat: ['chat', async (shop, i) => { const id = 'panel' + int(i.uid || 0); if (i.reset) { run("DELETE FROM convs WHERE shop_id=? AND channel='test' AND ext_id=?", shop.id, id); return { ok: 1 }; } const m = await C.incoming({ shop, channel: 'test', extId: id, text: S(i.text, 1000) }); return { text: m?.text || 'AI এখন বন্ধ আছে', live: AI.live() }; }],
  orders: ['read', (shop, i) => { const q = S(i.q, 60), l = `%${D.enDigits(q)}%`; return all(`SELECT * FROM orders WHERE shop_id=? ${i.status ? 'AND status=?' : 'AND ?<>\'x\''} AND (phone LIKE ? OR no LIKE ? OR name LIKE ? OR trxid LIKE ?) ORDER BY id DESC LIMIT 150`, shop.id, S(i.status, 20), l, l, `%${q}%`, l).map(o => pubOrder(shop, o)); }],
  order_new: ['orders', (shop, i) => O.createOrder(shop, { ...i, channel: 'manual', conv_id: null, ad_ref: '' })],
  order_status: ['orders', (shop, i) => pubOrder(shop, O.setStatus(shop, int(i.id), S(i.status)))],
  order_edit: ['orders', (shop, i) => { const o = get('SELECT * FROM orders WHERE id=? AND shop_id=?', int(i.id), shop.id); if (!o || !['new', 'accepted'].includes(o.status) || o.consignment) fail('এই অর্ডার আর বদলানো যায় না'); const ph = D.phoneOf(i.phone), a = S(i.address, 300); if (!ph || a.length < 8 || !S(i.name)) fail('নাম, নম্বর ও ঠিকানা ঠিক করে দিন'); const d = int(i.delivery, 0, 1e5); run('UPDATE orders SET name=?,phone=?,address=?,delivery=?,total=subtotal+?,note=? WHERE id=?', S(i.name, 80), ph, a, d, d, S(i.note, 300), o.id); return { ok: 1 }; }],
  order_paid: ['orders', (shop, i) => { const t = S(i.trxid, 20).toUpperCase().replace(/[^A-Z0-9]/g, ''); if (i.paid && t && get('SELECT 1 FROM orders WHERE shop_id=? AND trxid=? AND paid=1 AND id<>?', shop.id, t, int(i.id))) fail('এই TrxID দিয়ে আগেই একটি অর্ডারের টাকা মেলানো হয়েছে'); run('UPDATE orders SET paid=?, trxid=? WHERE id=? AND shop_id=?', i.paid ? 1 : 0, t, int(i.id), shop.id); return { ok: 1 }; }],
  courier: ['orders', async (shop, i) => { if (!D.plan(shop).pro) fail('কুরিয়ার বুকিংয়ের জন্য বিজনেস প্যাকেজ লাগবে'); return pubOrder(shop, await O.book(shop, int(i.id), S(i.courier))); }],
  courier_sync: ['orders', async shop => ({ changed: await O.syncCourier(shop) })],
  products: ['read', shop => all('SELECT * FROM products WHERE shop_id=? ORDER BY active DESC, id DESC', shop.id)],
  product_save: ['catalog', (shop, i) => {
    const v = [S(i.name, 150) || fail('প্রোডাক্টের নাম দিন'), S(i.keywords, 300), int(i.price, 1), int(i.stock, 0), S(i.variants, 300).replace(/،/g, ','), S(i.description, 800), img(i.image), i.active === false ? 0 : 1];
    if (i.id) run('UPDATE products SET name=?,keywords=?,price=?,stock=?,variants=?,description=?,image=?,active=?,low_sent=0 WHERE id=? AND shop_id=?', ...v, int(i.id), shop.id);
    else { if (get('SELECT COUNT(*) n FROM products WHERE shop_id=?', shop.id).n >= D.plan(shop).products) fail('প্যাকেজের প্রোডাক্ট লিমিট শেষ'); run('INSERT INTO products(name,keywords,price,stock,variants,description,image,active,shop_id) VALUES(?,?,?,?,?,?,?,?,?)', ...v, shop.id); }
    return { ok: 1 };
  }],
  product_del: ['catalog', (shop, i) => { run('DELETE FROM products WHERE id=? AND shop_id=?', int(i.id), shop.id); return { ok: 1 }; }],
  upload: ['catalog', (shop, i) => { const b = Buffer.from(String(i.data || '').replace(/^data:[^,]*,/, ''), 'base64'); if (b.length > 3e6) fail('ছবি ৩ MB এর কম হতে হবে'); const x = b.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpg' : b.subarray(0, 4).toString('hex') === '89504e47' ? 'png' : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : fail('JPG, PNG বা WebP ছবি দিন'); const n = crypto.randomBytes(12).toString('hex') + '.' + x; fs.writeFileSync(path.join(D.DATA_DIR, 'uploads', n), b); return { url: '/uploads/' + n }; }],
  import: ['catalog', async (shop, i) => {
    if (!D.plan(shop).pro) fail('সাইট সিঙ্কের জন্য বিজনেস প্যাকেজ লাগবে');
    const u = 'https://' + S(i.site, 200).replace(/^https?:\/\//, '').replace(/\/+$/, ''); let list = [];
    if (i.kind === 'shopify') list = ((await safeFetch(new URL(u).origin + '/products.json?limit=250')).products || []).map(p => ({ ext: 'sh' + p.id, name: p.title, price: Number(p.variants?.[0]?.price), stock: p.variants?.some(v => v.available) ? 10 : 0, variants: p.variants?.length > 1 ? p.variants.map(v => v.title.replace(/,/g, ' ')).join(', ') : '', description: p.body_html, image: p.images?.[0]?.src }));
    else for (let pg = 1; pg <= 5; pg++) { const r = await safeFetch(`${u}/wp-json/wc/v3/products?status=publish&per_page=100&page=${pg}`, { Authorization: 'Basic ' + Buffer.from(`${S(i.key)}:${S(i.secret)}`).toString('base64') }); if (!Array.isArray(r)) break; list.push(...r.map(p => ({ ext: 'wc' + p.id, name: p.name, price: Number(p.price), stock: p.stock_quantity ?? (p.stock_status === 'instock' ? 10 : 0), variants: (p.attributes || []).find(a => a.variation)?.options?.map(o => o.replace(/,/g, ' ')).join(', ') || '', description: p.short_description || p.description, image: p.images?.[0]?.src }))); if (r.length < 100) break; }
    return { count: saveImported(shop, list) };
  }],
  learn: ['read', shop => ({ faqs: all('SELECT * FROM faqs WHERE shop_id=? ORDER BY id DESC', shop.id), unanswered: all('SELECT * FROM unanswered WHERE shop_id=? ORDER BY id DESC LIMIT 100', shop.id) })],
  faq_save: ['catalog', (shop, i) => { const q = S(i.q, 300), a = S(i.a, 1000); if (!q || !a) fail('প্রশ্ন ও উত্তর দুটোই দিন'); if (i.id) run('UPDATE faqs SET q=?,a=? WHERE id=? AND shop_id=?', q, a, int(i.id), shop.id); else run('INSERT INTO faqs(shop_id,q,a) VALUES(?,?,?)', shop.id, q, a); if (i.from) run('DELETE FROM unanswered WHERE id=? AND shop_id=?', int(i.from), shop.id); return { ok: 1 }; }],
  faq_del: ['catalog', (shop, i) => { run('DELETE FROM faqs WHERE id=? AND shop_id=?', int(i.id), shop.id); return { ok: 1 }; }],
  unanswered_del: ['catalog', (shop, i) => { run('DELETE FROM unanswered WHERE id=? AND shop_id=?', int(i.id), shop.id); return { ok: 1 }; }],
  customers: ['read', (shop, i) => { const l = `%${S(i.q, 60)}%`; return all(`SELECT c.*, COUNT(o.id) orders, COALESCE(SUM(CASE WHEN o.${REPORT_OK} THEN o.total END),0) spent FROM customers c LEFT JOIN orders o ON o.customer_id=c.id WHERE c.shop_id=? AND (c.name LIKE ? OR c.phone LIKE ? OR c.tags LIKE ?) GROUP BY c.id ORDER BY c.id DESC LIMIT 300`, shop.id, l, `%${D.enDigits(S(i.q, 60))}%`, l).map(c => ({ ...c, risk: O.risk(shop.id, c.phone) })); }],
  customer_save: ['orders', (shop, i) => { run('UPDATE customers SET note=?,tags=? WHERE id=? AND shop_id=?', S(i.note, 500), S(i.tags, 200), int(i.id), shop.id); return { ok: 1 }; }],
  customer_del: ['admin', (shop, i) => { const c = get('SELECT * FROM customers WHERE id=? AND shop_id=?', int(i.id), shop.id); if (!c) fail('পাওয়া যায়নি'); D.tx(() => { run("UPDATE orders SET name='মুছে ফেলা', phone='', address='', customer_id=NULL WHERE customer_id=? AND shop_id=?", c.id, shop.id); run('DELETE FROM convs WHERE customer_id=? AND shop_id=?', c.id, shop.id); run('DELETE FROM customers WHERE id=?', c.id); }); return { ok: 1 }; }],
  report: ['read', (shop, i) => report(shop, [7, 30, 90].includes(Number(i.days)) ? Number(i.days) : 7)],
  ads: ['admin', async shop => { const s = D.shopSecrets(shop); if (!s.ad_token) return null; const j = await C.call(`${C.GRAPH}/${s.ad_account}/insights?fields=spend,impressions,clicks,ctr,cpc&date_preset=last_7d`, null, s.ad_token).catch(e => fail(e.message)); return j.data?.[0] || { spend: 0 }; }],
  settings: ['admin', (shop, i, x) => { const s = D.shopSecrets(shop); return { shop: { name: shop.name, slug: shop.slug, type: shop.type, phone: shop.phone, address: shop.address }, settings: D.shopSettings(shop), conn: { facebook: s.fb_name && s.fb_token ? s.fb_name : '', instagram: !!shop.ig_id, whatsapp: s.wa_name || '', telegram: s.tg_name || '', steadfast: !!s.sf_key, pathao: !!s.pt_id, ads: s.ad_account || '' }, link_code: C.linkCode(shop), origin: x.origin, channels: D.plan(shop).channels }; }],
  settings_save: ['admin', (shop, i) => {
    const old = D.parse(shop.settings, {}), n = { ...old }, v = i.settings || {};
    for (const k of ['ai_enabled', 'comment_reply', 'followup', 'daily_report']) if (k in v) n[k] = !!v[k];
    for (const [k, l] of [['honor', 30], ['assistant', 40], ['intro', 1500], ['policy', 3000], ['comment_text', 300], ['followup_text', 500], ['store_note', 500], ['pay_number', 40]]) if (k in v) n[k] = S(v[k], l);
    if ('hours_mode' in v) n.hours_mode = v.hours_mode === 'hours' ? 'hours' : 'always'; if ('overage' in v) n.overage = v.overage === 'continue' ? 'continue' : 'stop';
    for (const k of ['open', 'close']) if (/^\d\d:\d\d$/.test(v[k] || '')) n[k] = v[k];
    if ('pixel' in v) n.pixel = D.enDigits(v.pixel).replace(/\D/g, '').slice(0, 20); if ('followup_hours' in v) n.followup_hours = int(v.followup_hours, 1, 20);
    if (v.delivery) { n.delivery = {}; for (const z of ['inside', 'near', 'outside']) { const d = v.delivery[z] || {}; n.delivery[z] = { label: S(d.label, 60), fee: int(d.fee, 0, 1e5), days: S(d.days, 40), keys: S(d.keys, 3000) }; } }
    if (i.shop) { const sl = slugify(i.shop.slug) || shop.slug; if (get('SELECT 1 FROM shops WHERE slug=? AND id<>?', sl, shop.id)) fail('এই লিংক-নাম আগেই ব্যবহার হয়েছে'); run('UPDATE shops SET name=?,slug=?,type=?,phone=?,address=? WHERE id=?', S(i.shop.name, 100) || shop.name, sl, S(i.shop.type, 60), S(i.shop.phone, 30), S(i.shop.address), shop.id); }
    run('UPDATE shops SET settings=? WHERE id=?', JSON.stringify(n), shop.id); return { ok: 1 };
  }],
  connect: ['admin', async (shop, i, x) => {
    const v = i.values || {};
    if (['facebook', 'whatsapp', 'telegram'].includes(i.kind)) return { text: await C.connect(shop, i.kind, v, x.origin).catch(e => fail(e.user ? e.message : 'কানেক্ট হয়নি: ' + e.message)) };
    const F = { steadfast: ['sf_key', 'sf_secret'], pathao: ['pt_id', 'pt_secret', 'pt_user', 'pt_pass', 'pt_store'], ads: ['ad_account', 'ad_token'] }[i.kind] || fail('অজানা'); if (!D.plan(shop).pro) fail('এর জন্য বিজনেস প্যাকেজ লাগবে');
    const s = D.shopSecrets(shop); F.forEach(k => { s[k] = S(v[k], 500) || fail('সব ঘর পূরণ করুন'); }); if (i.kind === 'ads') { s.ad_account = 'act_' + s.ad_account.replace(/\D/g, ''); } run('UPDATE shops SET secrets=? WHERE id=?', D.encrypt(s), shop.id); return { text: 'সংরক্ষণ হয়েছে' };
  }],
  disconnect: ['admin', (shop, i) => { C.disconnect(shop, S(i.kind)); return { ok: 1 }; }],
  team: ['admin', shop => all('SELECT id,username,name,role FROM users WHERE shop_id=? ORDER BY id', shop.id)],
  team_add: ['admin', (shop, i) => { if (get("SELECT COUNT(*) n FROM users WHERE shop_id=? AND role<>'owner'", shop.id).n >= D.plan(shop).team) fail('প্যাকেজের টিম লিমিট শেষ'); if (!['manager', 'staff', 'viewer'].includes(i.role)) fail('ভূমিকা বাছাই করুন'); addUser(shop.id, i.username, i.password, i.name, i.role); return { ok: 1 }; }],
  team_del: ['admin', (shop, i) => { run("DELETE FROM users WHERE id=? AND shop_id=? AND role<>'owner'", int(i.id), shop.id); return { ok: 1 }; }],
  billing: ['admin', shop => { const c = D.platform(), u = C.usage(shop); return { plan: shop.plan, trial: shop.trial, expires_at: shop.expires_at, service: C.service(shop), usage: u, extra_cost: Math.round(u.extra * c.overage * 100) / 100, overage: c.overage, plans: plans(), bkash: c.bkash, nagad: c.nagad, payments: all('SELECT * FROM payments WHERE shop_id=? ORDER BY id DESC LIMIT 20', shop.id) }; }],
  pay: ['admin', (shop, i) => { const p = plans().find(x => x.id === i.plan) || fail('প্যাকেজ বাছাই করুন'), t = S(i.trxid, 20).toUpperCase().replace(/[^A-Z0-9]/g, ''); if (t.length < 6) fail('সঠিক TrxID দিন'); if (get('SELECT 1 FROM payments WHERE trxid=?', t)) fail('এই TrxID আগেই জমা হয়েছে'); run('INSERT INTO payments(shop_id,plan,amount,method,trxid,created) VALUES(?,?,?,?,?,?)', shop.id, p.id, p.price, i.method === 'nagad' ? 'nagad' : 'bkash', t, now()); return { ok: 1 }; }]
};
const plans = () => Object.entries(D.PLANS).map(([id, p]) => ({ id, ...p, price: D.platform().prices[id] }));
function addUser(shopId, username, password, name, role) { username = S(username, 40).toLowerCase(); if (!/^[a-z0-9._-]{3,40}$/.test(username)) fail('ইউজারনেম ইংরেজি ছোট হাতের, কমপক্ষে ৩ অক্ষর'); if (String(password || '').length < 8) fail('পাসওয়ার্ড কমপক্ষে ৮ অক্ষর'); if (get('SELECT 1 FROM users WHERE username=?', username)) fail('এই ইউজারনেম আগেই আছে'); run('INSERT INTO users(shop_id,username,pass,name,role,created) VALUES(?,?,?,?,?,?)', shopId, username, D.hashPass(String(password)), S(name, 80), role, now()); }

/* ---------- Platform owner API ---------- */
const SUPER = {
  shops: () => all('SELECT id,slug,name,type,phone,plan,trial,expires_at,blocked FROM shops ORDER BY id').map(s => ({ ...s, service: C.service(s), chats: C.usage(s).month })),
  leads: () => all('SELECT * FROM leads ORDER BY id DESC LIMIT 200'),
  lead_done: i => { run("UPDATE leads SET status='closed' WHERE id=?", int(i.id)); return { ok: 1 }; },
  shop_add: i => {
    const name = S(i.name, 100) || fail('দোকানের নাম দিন'), pass = crypto.randomBytes(6).toString('base64url'); let slug = slugify(i.slug) || slugify(name) || 'shop'; if (get('SELECT 1 FROM shops WHERE slug=?', slug)) slug += '-' + crypto.randomInt(100, 999);
    D.tx(() => { const id = Number(run('INSERT INTO shops(slug,name,type,phone,plan,trial,expires_at,created) VALUES(?,?,?,?,?,1,?,?)', slug, name, S(i.type, 60), S(i.phone, 30), D.PLANS[i.plan] ? i.plan : 'business', now() + D.platform().trial_days * DAY, now()).lastInsertRowid); addUser(id, i.username, pass, i.owner, 'owner'); if (i.lead) run("UPDATE leads SET status='opened' WHERE id=?", int(i.lead)); });
    return { username: S(i.username).toLowerCase(), password: pass, slug };
  },
  shop_set: i => { const s = get('SELECT * FROM shops WHERE id=?', int(i.id)) || fail('পাওয়া যায়নি'); if (i.days) run('UPDATE shops SET expires_at=? WHERE id=?', Math.max(now(), s.expires_at) + int(i.days, 1, 3650) * DAY, s.id); if (D.PLANS[i.plan]) run('UPDATE shops SET plan=? WHERE id=?', i.plan, s.id); if ('blocked' in i) run('UPDATE shops SET blocked=? WHERE id=?', i.blocked ? 1 : 0, s.id); return { ok: 1 }; },
  shop_pass: i => { const u = get("SELECT * FROM users WHERE shop_id=? AND role='owner'", int(i.id)) || fail('এই দোকানের মালিক অ্যাকাউন্ট নেই'), pass = crypto.randomBytes(6).toString('base64url'); run('UPDATE users SET pass=? WHERE id=?', D.hashPass(pass), u.id); run('DELETE FROM sessions WHERE user_id=?', u.id); return { username: u.username, password: pass }; },
  payments: () => all('SELECT p.*, s.name shop FROM payments p JOIN shops s ON s.id=p.shop_id ORDER BY p.id DESC LIMIT 200'),
  payment_set: i => D.tx(() => { const p = get("SELECT * FROM payments WHERE id=? AND status='pending'", int(i.id)) || fail('আগেই দেখা হয়েছে'); run('UPDATE payments SET status=? WHERE id=?', i.ok ? 'approved' : 'rejected', p.id); if (i.ok) { const s = get('SELECT * FROM shops WHERE id=?', p.shop_id); run('UPDATE shops SET plan=?, trial=0, expires_at=? WHERE id=?', p.plan, Math.max(now(), s.expires_at) + 30 * DAY, s.id); } return { ok: 1 }; }),
  platform: (i, x) => { const s = D.platformSecrets(); return { config: D.platform(), has_key: !!s.ai_key, has_meta: !!s.meta_secret, verify: verifyToken(), origin: x.origin }; },
  platform_save: i => {
    const c = D.platform(), v = i.config || {}, s = D.platformSecrets();
    for (const k of ['brand', 'contact_phone', 'contact_address', 'bkash', 'nagad', 'ai_model', 'stt_model']) if (k in v) c[k] = S(v[k], 120);
    if (v.socials) for (const k of Object.keys(c.socials)) { const u = S(v.socials[k], 300); if (u && !/^https?:\/\//.test(u)) fail('লিংক https:// দিয়ে শুরু করুন'); c.socials[k] = u; }
    if ('ai_provider' in v) c.ai_provider = ['demo', 'claude', 'openai'].includes(v.ai_provider) ? v.ai_provider : 'demo';
    if ('ai_base' in v) { if (v.ai_base && !/^https:\/\//.test(v.ai_base) && process.env.ALLOW_HTTP_AI !== '1') fail('API ঠিকানা https হতে হবে'); c.ai_base = S(v.ai_base, 200); }
    if (v.prices) for (const k of Object.keys(D.PLANS)) c.prices[k] = int(v.prices[k], 0, 1e6); if ('overage' in v) c.overage = Math.max(0, Number(v.overage) || 0); if ('trial_days' in v) c.trial_days = int(v.trial_days, 1, 90);
    if (S(i.ai_key, 400)) s.ai_key = S(i.ai_key, 400); if (S(i.meta_secret)) s.meta_secret = S(i.meta_secret);
    if (c.ai_provider === 'openai' && !c.ai_model) fail('মডেলের নাম লিখুন');
    D.setPlatform('config', JSON.stringify(c)); D.setPlatform('secrets', D.encrypt(s)); return { ok: 1 };
  }
};
function verifyToken() { let v = get("SELECT v FROM platform WHERE k='verify'")?.v; if (!v) D.setPlatform('verify', v = crypto.randomBytes(12).toString('hex')); return v; }

/* ---------- Online store pages (server-rendered so Facebook and Google can read them) ---------- */
function storePage(req, res, shop, pid) {
  const set = D.shopSettings(shop), on = !['expired', 'blocked'].includes(C.service(shop)), ps = all('SELECT id,name,price,stock,variants,description,image FROM products WHERE shop_id=? AND active=1 ORDER BY stock>0 DESC, id DESC', shop.id), one = pid ? ps.find(p => p.id === Number(pid)) : null, o = originOf(req);
  if (!on || (pid && !one)) return send(res, 404, '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><p style="font:18px sans-serif;padding:40px">পেজটি এখন পাওয়া যাচ্ছে না।', 'text/html; charset=utf-8');
  const title = one ? `${one.name}, ${D.taka(one.price)} | ${shop.name}` : `${shop.name} | অনলাইন স্টোর`, desc = one?.description || set.intro || `${shop.name} থেকে ঘরে বসে অর্ডার করুন।`, abs = u => u ? (u[0] === '/' ? o + u : u) : '';
  const data = { slug: shop.slug, name: shop.name, products: ps, one: one?.id || null, zones: Object.values(set.delivery).map(z => ({ label: z.label, fee: z.fee, days: z.days })), pay: set.pay_number, pixel: set.pixel };
  const ld = one ? { '@context': 'https://schema.org', '@type': 'Product', name: one.name, description: one.description || one.name, image: abs(one.image) || undefined, offers: { '@type': 'Offer', priceCurrency: 'BDT', price: one.price, availability: 'https://schema.org/' + (one.stock > 0 ? 'InStock' : 'OutOfStock'), url: `${o}/s/${shop.slug}/p/${one.id}` } } : { '@context': 'https://schema.org', '@type': 'Store', name: shop.name, url: `${o}/s/${shop.slug}`, telephone: shop.phone || undefined, address: shop.address || undefined };
  const js = x => JSON.stringify(x).replace(/</g, '\\u003c');
  send(res, 200, `<!doctype html><html lang="bn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(desc.slice(0, 160))}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc.slice(0, 160))}">${one?.image ? `<meta property="og:image" content="${esc(abs(one.image))}">` : ''}<link rel="canonical" href="${esc(`${o}/s/${shop.slug}${one ? '/p/' + one.id : ''}`)}"><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/style.css"><script type="application/ld+json">${js(ld)}</script></head><body class="store">
<header class="s-head"><a href="/s/${esc(shop.slug)}">${esc(shop.name)}</a><button id="cartBtn" class="btn small">কার্ট <span id="cartN">০</span></button></header>
<main class="s-main">${set.store_note ? `<p class="s-note">${esc(set.store_note)}</p>` : ''}${one ? `<article class="s-one"><div class="s-pic">${one.image ? `<img src="${esc(one.image)}" alt="${esc(one.name)}">` : ''}</div><div><h1>${esc(one.name)}</h1><p class="s-price">${D.taka(one.price)}</p><p>${esc(one.description)}</p><div id="buy"></div><p><a href="/s/${esc(shop.slug)}">সব প্রোডাক্ট দেখুন</a></p></div></article>` : `<h1 class="s-title">সব প্রোডাক্ট</h1><div class="s-grid">${ps.map(p => `<a class="s-card" href="/s/${esc(shop.slug)}/p/${p.id}"><div class="s-pic">${p.image ? `<img loading="lazy" src="${esc(p.image)}" alt="${esc(p.name)}">` : ''}</div><b>${esc(p.name)}</b><span>${p.stock > 0 ? D.taka(p.price) : 'স্টক শেষ'}</span></a>`).join('') || '<p>শিগগির প্রোডাক্ট আসছে।</p>'}</div>`}</main>
<footer class="s-foot">${esc([shop.name, shop.address, shop.phone].filter(Boolean).join(' · '))}</footer><dialog id="cart"></dialog><script id="data" type="application/json">${js(data)}</script><script src="/store.js"></script><script src="/widget.js" data-shop="${esc(shop.slug)}" async></script></body></html>`, 'text/html; charset=utf-8', { 'X-Frame-Options': 'SAMEORIGIN' });
}

/* ---------- Router ---------- */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
async function route(req, res) {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), post = req.method === 'POST', ip = ipOf(req); let m;
  if (p === '/health') return send(res, 200, { ok: true });

  if (p === '/webhook/meta') {
    if (!post) return u.searchParams.get('hub.verify_token') === verifyToken() ? send(res, 200, String(u.searchParams.get('hub.challenge') || ''), 'text/plain') : send(res, 403, 'no', 'text/plain');
    const raw = await body(req), sec = D.platformSecrets().meta_secret; if (!sec) return send(res, 403, 'no', 'text/plain');
    const want = Buffer.from('sha256=' + crypto.createHmac('sha256', sec).update(raw).digest('hex')), got = Buffer.from(String(req.headers['x-hub-signature-256'] || ''));
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return send(res, 403, 'no', 'text/plain');
    send(res, 200, 'ok', 'text/plain'); try { C.metaEvent(JSON.parse(raw)); } catch (e) { console.error('[meta]', e); } return;
  }
  if (post && (m = p.match(/^\/webhook\/telegram\/(\d+)$/))) {
    const shop = get('SELECT * FROM shops WHERE id=?', Number(m[1])); const raw = await body(req, 1e6);
    if (!shop || !D.shopSecrets(shop).tg_token || req.headers['x-telegram-bot-api-secret-token'] !== C.tgSecret(shop)) return send(res, 403, 'no', 'text/plain');
    send(res, 200, 'ok', 'text/plain'); try { C.telegramEvent(shop, JSON.parse(raw)); } catch (e) { console.error('[tg]', e); } return;
  }

  if ((m = p.match(/^\/api\/w\/([a-z0-9-]+)$/))) { // website chat box
    if (req.method === 'OPTIONS') return send(res, 204, '', 'text/plain', CORS);
    const shop = get('SELECT * FROM shops WHERE slug=?', m[1]); if (!shop || ['expired', 'blocked'].includes(C.service(shop))) return send(res, 404, { error: 'বন্ধ আছে' }, undefined, CORS);
    const i = post ? JSON.parse(await body(req, 1e5)) : Object.fromEntries(u.searchParams), demo = !!i.demo && shop.slug === 'demo', ch = demo ? 'demo' : 'website';
    if (!i.cid) return send(res, 200, { name: shop.name, assistant: D.shopSettings(shop).assistant }, undefined, CORS);
    if (!/^[a-f0-9]{32}$/.test(i.cid)) fail('ভুল অনুরোধ');
    if (post) { limit('w' + ip, 40, 6e4); limit('wc' + i.cid, 12, 6e4); const t = S(i.text, 1000); if (!t) fail('মেসেজ লিখুন'); await C.incoming({ shop, channel: ch, extId: i.cid, text: t }); }
    const c = get('SELECT id FROM convs WHERE shop_id=? AND channel=? AND ext_id=?', shop.id, ch, i.cid);
    return send(res, 200, { messages: c ? all('SELECT id,who,text FROM messages WHERE conv_id=? AND id>? ORDER BY id LIMIT 100', c.id, Number(i.after) || 0) : [] }, undefined, CORS);
  }

  if (p.startsWith('/api/')) {
    if (post && req.headers['x-app'] !== '1') return send(res, 403, { error: 'no' });
    const name = p.slice(5), i = post ? JSON.parse((await body(req)).toString() || '{}') : Object.fromEntries(u.searchParams);
    if (name === 'public') { const c = D.platform(); return send(res, 200, { brand: c.brand, phone: c.contact_phone, address: c.contact_address, socials: c.socials, trial_days: c.trial_days, plans: plans() }); }
    if (name === 'login' && post) {
      limit('l' + ip, 10, 9e5); const un = S(i.username, 40).toLowerCase(); limit('lu' + un, 10, 9e5);
      const x = get('SELECT * FROM users WHERE username=?', un), ok = D.checkPass(String(i.password || '').slice(0, 200), x?.pass || DUMMY); if (!x || !ok) fail('ইউজারনেম বা পাসওয়ার্ড ভুল');
      const t = crypto.randomBytes(32).toString('base64url'); run('DELETE FROM sessions WHERE expires<?', now()); run('INSERT INTO sessions VALUES(?,?,?)', D.sha(t), x.id, now() + 14 * DAY); return send(res, 200, { ok: 1 }, undefined, { 'Set-Cookie': cookie(req, t, 14 * 86400) });
    }
    if (name === 'apply' && post) { limit('a' + ip, 5, 36e5); const ph = D.phoneOf(i.phone); if (!S(i.name) || !ph) fail('নাম ও সঠিক মোবাইল নম্বর দিন'); run('INSERT INTO leads(name,phone,shop,type,created) VALUES(?,?,?,?,?)', S(i.name, 80), ph, S(i.shop, 100), S(i.type, 60), now()); return send(res, 200, { ok: 1 }); }
    if ((m = name.match(/^store\/([a-z0-9-]+)\/order$/)) && post) { limit('o' + ip, 8, 6e5); const shop = get('SELECT * FROM shops WHERE slug=?', m[1]); if (!shop || ['expired', 'blocked'].includes(C.service(shop))) fail('স্টোর এখন বন্ধ'); const o = O.createOrder(shop, { items: i.items, name: i.name, phone: i.phone, address: i.address, note: i.note, trxid: i.trxid, ad_ref: S(i.ad, 80), channel: 'store' }); return send(res, 200, { no: o.no, delivery: o.delivery, total: o.total }); }

    const me = session(req); if (!me) return send(res, 401, { error: 'লগইন করুন' });
    if (!post && !['me', 'csv/customers', 'csv/orders'].includes(name)) return send(res, 405, { error: 'POST' });
    const isSuper = me.role === 'super', shop = get('SELECT * FROM shops WHERE id=?', isSuper ? Number(req.headers['x-shop'] || u.searchParams.get('shop')) || get('SELECT MIN(id) id FROM shops').id : me.shop_id), rights = RIGHTS[me.role] || [];
    if (name === 'logout') { run('DELETE FROM sessions WHERE token=?', D.sha(/sid=([\w-]+)/.exec(req.headers.cookie)[1])); return send(res, 200, { ok: 1 }, undefined, { 'Set-Cookie': cookie(req, '', 0) }); }
    if (name === 'me') return send(res, 200, { id: me.id, name: me.name || me.username, role: me.role, rights, brand: D.platform().brand, live: AI.live(), shop: shop && { id: shop.id, name: shop.name, slug: shop.slug, plan: shop.plan, pro: D.plan(shop).pro, service: C.service(shop), expires_at: shop.expires_at, ai: D.shopSettings(shop).ai_enabled }, shops: isSuper ? all('SELECT id,name FROM shops ORDER BY id') : [] });
    if (name === 'password') { if (!D.checkPass(String(i.old || ''), me.pass)) fail('আগের পাসওয়ার্ড ভুল'); if (String(i.new || '').length < 8) fail('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষর'); run('UPDATE users SET pass=? WHERE id=?', D.hashPass(String(i.new)), me.id); run('DELETE FROM sessions WHERE user_id=? AND token<>?', me.id, D.sha(/sid=([\w-]+)/.exec(req.headers.cookie)[1])); if (isSuper) fs.rmSync(path.join(D.DATA_DIR, 'first-login.txt'), { force: true }); return send(res, 200, { ok: 1 }); }
    const ctx = { origin: originOf(req), me };
    if (name.startsWith('super/')) { const f = Object.hasOwn(SUPER, name.slice(6)) && SUPER[name.slice(6)]; return !isSuper || !f ? send(res, 403, { error: 'অনুমতি নেই' }) : send(res, 200, await f(i, ctx)); }
    if (!shop) return send(res, 404, { error: 'দোকান নেই' });
    if (name === 'csv/customers' || name === 'csv/orders') { if (!rights.includes('orders')) return send(res, 403, { error: 'অনুমতি নেই' }); const c = name.endsWith('customers') ? [['Name', 'Phone', 'Address', 'Tags', 'Note'], ...all('SELECT name,phone,address,tags,note FROM customers WHERE shop_id=?', shop.id).map(Object.values)] : [['Order', 'Date', 'Name', 'Phone', 'Address', 'Total', 'Status', 'Channel', 'Tracking'], ...all('SELECT no,created,name,phone,address,total,status,channel,tracking FROM orders WHERE shop_id=? ORDER BY id DESC', shop.id).map(o => Object.values({ ...o, created: D.dayKey(o.created) }))]; return send(res, 200, csv(c), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="${name.slice(4)}.csv"` }); }
    const h = Object.hasOwn(API, name) && API[name]; if (!h) return send(res, 404, { error: 'নেই' });
    if (!rights.includes(h[0])) return send(res, 403, { error: 'আপনার এই কাজের অনুমতি নেই' });
    return send(res, 200, await h[1](shop, i, ctx) ?? null);
  }
  if (post) return send(res, 404, 'Not found', 'text/plain');
  if ((m = p.match(/^\/s\/([a-z0-9-]+)(?:\/p\/(\d+))?\/?$/))) { const shop = get('SELECT * FROM shops WHERE slug=?', m[1]); return shop ? storePage(req, res, shop, m[2]) : send(res, 404, 'Not found', 'text/plain'); }
  if (p.startsWith('/uploads/')) return file(res, path.join(D.DATA_DIR, 'uploads'), p.slice(9), 'public, max-age=31536000, immutable');
  if (p === '/robots.txt') return send(res, 200, 'User-agent: *\nDisallow: /panel\nDisallow: /api/\n', 'text/plain');
  return file(res, PUB, p === '/' || p === '/apply' ? 'index.html' : p === '/panel' ? 'panel.html' : p.slice(1), p.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : undefined);
}
const server = http.createServer((req, res) => route(req, res).catch(e => {
  if (!e.user && !(e instanceof SyntaxError) && !(e instanceof URIError)) console.error('[error]', req.url, e);
  if (!res.headersSent) send(res, e.user || e instanceof SyntaxError || e instanceof URIError ? 400 : 500, { error: e.user ? e.message : 'কাজটি হয়নি, আবার চেষ্টা করুন' }, undefined, req.url.startsWith('/api/w/') ? CORS : {});
}));

/* ---------- Timed work ---------- */
const once = k => { if (get('SELECT 1 FROM platform WHERE k=?', k)) return false; D.setPlatform(k, String(now())); return true; };
let lastSync = 0;
async function tick() {
  const today = D.dayKey(), hour = Number(D.dhaka().slice(11, 13)), sync = now() - lastSync > 36e5; if (sync) lastSync = now();
  for (const shop of all('SELECT * FROM shops WHERE blocked=0')) try {
    const set = D.shopSettings(shop), sv = C.service(shop), left = Math.ceil((shop.expires_at - now()) / DAY);
    if (sv === 'ok' && left <= 2 && once(`t:${today}:exp:${shop.id}`)) await C.notifyOwner(shop, `আপনার প্যাকেজের মেয়াদ আর ${D.bn(left)} দিন। প্যানেলের "প্যাকেজ ও বিল" থেকে রিনিউ করুন।`);
    if (sv === 'grace' && once(`t:${today}:exp:${shop.id}`)) await C.notifyOwner(shop, `মেয়াদ শেষ হয়েছে। সার্ভিস আর ${D.bn(Math.ceil((shop.expires_at + C.GRACE - now()) / DAY))} দিন চলবে। এখনই রিনিউ করুন।`);
    if (sv === 'expired') continue;
    if (set.tg_chat) for (const p of all('SELECT * FROM products WHERE shop_id=? AND active=1 AND stock<=5 AND low_sent=0 LIMIT 10', shop.id)) { run('UPDATE products SET low_sent=1 WHERE id=?', p.id); await C.notifyOwner(shop, `স্টক কম: ${p.name}, আছে ${D.bn(p.stock)}টি`); }
    if (set.daily_report && set.tg_chat && hour >= 21 && once(`t:${today}:rep:${shop.id}`)) { const l = all(`SELECT total FROM orders WHERE shop_id=? AND created>=? AND ${REPORT_OK}`, shop.id, Date.parse(today + 'T00:00:00+06:00')); await C.notifyOwner(shop, `আজকের রিপোর্ট\nঅর্ডার ${D.bn(l.length)}টি, বিক্রি ${D.taka(l.reduce((a, o) => a + o.total, 0))}\nনতুন কথোপকথন ${D.bn(C.usage(shop).day)}\nমানুষ দরকার এমন চ্যাট ${D.bn(get("SELECT COUNT(*) n FROM convs WHERE shop_id=? AND needs_human=1 AND channel NOT IN('test','demo')", shop.id).n)}`); }
    if (set.followup && D.plan(shop).pro && hour >= 9 && hour < 22) for (const c of all("SELECT * FROM convs WHERE shop_id=? AND ai_on=1 AND needs_human=0 AND followed=0 AND channel IN('facebook','instagram','whatsapp','telegram') AND last_in BETWEEN ? AND ? AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.conv_id=convs.id AND o.created>convs.last_in-86400000) LIMIT 20", shop.id, now() - 23 * 36e5, now() - set.followup_hours * 36e5)) { run('UPDATE convs SET followed=1 WHERE id=?', c.id); await C.say(shop, c, set.followup_text, 'ai'); }
    if (sync && D.plan(shop).pro) await O.syncCourier(shop);
  } catch (e) { console.error('[tick]', shop.id, e.message); }
  run("DELETE FROM convs WHERE channel='demo' AND last_at<?", now() - DAY); run("DELETE FROM platform WHERE k LIKE 't:%' AND CAST(v AS INTEGER)<?", now() - 5 * DAY);
}
let busy = false; setInterval(() => { if (busy) return; busy = true; tick().finally(() => { busy = false; }); }, 6e4).unref();
server.listen(PORT, process.env.HOST || undefined, () => console.log(`Ready: http://localhost:${PORT}  (panel: /panel)`));
module.exports = { server, tick };
