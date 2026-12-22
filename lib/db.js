'use strict';
// Database, encryption and small shared helpers. Uses only Node built-ins.
process.removeAllListeners('warning');
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'app.db'));
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS platform(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS shops(id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, type TEXT DEFAULT '', phone TEXT DEFAULT '', address TEXT DEFAULT '',
  plan TEXT DEFAULT 'starter', trial INTEGER DEFAULT 1, expires_at INTEGER NOT NULL, blocked INTEGER DEFAULT 0, settings TEXT DEFAULT '{}', secrets TEXT DEFAULT '',
  fb_page TEXT, ig_id TEXT, wa_id TEXT, created INTEGER);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE, username TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, name TEXT DEFAULT '', role TEXT NOT NULL, created INTEGER);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, name TEXT NOT NULL, keywords TEXT DEFAULT '', price INTEGER NOT NULL, stock INTEGER DEFAULT 0,
  variants TEXT DEFAULT '', description TEXT DEFAULT '', image TEXT DEFAULT '', active INTEGER DEFAULT 1, ext_id TEXT, low_sent INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ip ON products(shop_id);
CREATE TABLE IF NOT EXISTS faqs(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, q TEXT NOT NULL, a TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS unanswered(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, conv_id INTEGER, q TEXT NOT NULL, created INTEGER);
CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, phone TEXT NOT NULL, name TEXT DEFAULT '', address TEXT DEFAULT '', note TEXT DEFAULT '', tags TEXT DEFAULT '', created INTEGER, UNIQUE(shop_id,phone));
CREATE TABLE IF NOT EXISTS convs(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, channel TEXT NOT NULL, ext_id TEXT NOT NULL, name TEXT DEFAULT '', customer_id INTEGER,
  ai_on INTEGER DEFAULT 1, needs_human INTEGER DEFAULT 0, reason TEXT DEFAULT '', unread INTEGER DEFAULT 0, last_text TEXT DEFAULT '', last_at INTEGER DEFAULT 0, last_in INTEGER DEFAULT 0, state TEXT DEFAULT '{}', ad_ref TEXT DEFAULT '', followed INTEGER DEFAULT 0, UNIQUE(shop_id,channel,ext_id));
CREATE INDEX IF NOT EXISTS ic ON convs(shop_id,last_at);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL, conv_id INTEGER NOT NULL REFERENCES convs(id) ON DELETE CASCADE, who TEXT NOT NULL, text TEXT DEFAULT '', media TEXT DEFAULT '', ext_id TEXT, failed TEXT DEFAULT '', created INTEGER);
CREATE INDEX IF NOT EXISTS im ON messages(conv_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS ime ON messages(shop_id,ext_id) WHERE ext_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, no TEXT NOT NULL, conv_id INTEGER, customer_id INTEGER, name TEXT, phone TEXT, address TEXT, zone TEXT, items TEXT,
  subtotal INTEGER, delivery INTEGER, total INTEGER, status TEXT DEFAULT 'new', channel TEXT, courier TEXT DEFAULT '', consignment TEXT DEFAULT '', tracking TEXT DEFAULT '', trxid TEXT DEFAULT '', paid INTEGER DEFAULT 0, note TEXT DEFAULT '', ad_ref TEXT DEFAULT '', created INTEGER, UNIQUE(shop_id,no));
CREATE INDEX IF NOT EXISTS io ON orders(shop_id,created);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, plan TEXT, amount INTEGER, method TEXT, trxid TEXT UNIQUE, status TEXT DEFAULT 'pending', created INTEGER);
CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY, name TEXT, phone TEXT, shop TEXT, type TEXT, status TEXT DEFAULT 'new', created INTEGER);
CREATE TABLE IF NOT EXISTS usage(shop_id INTEGER, day TEXT, n INTEGER DEFAULT 0, PRIMARY KEY(shop_id,day));
`);

const cache = new Map();
const st = sql => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
const all = (sql, ...a) => st(sql).all(...a);
const get = (sql, ...a) => st(sql).get(...a);
const run = (sql, ...a) => st(sql).run(...a);
function tx(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

// The key that protects saved tokens. Set APP_SECRET, or one is made and kept in the data folder.
function loadKey() {
  if (process.env.APP_SECRET) return crypto.createHash('sha256').update(process.env.APP_SECRET).digest();
  const f = path.join(DATA_DIR, 'secret.key');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex');
}
const KEY = loadKey();
function encrypt(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const d = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), d]).toString('base64');
}
function decrypt(s) {
  if (!s) return {};
  const b = Buffer.from(s, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
}

const PLANS = {
  starter: { name: 'স্টার্টার', price: 999, month: 1000, day: 50, products: 50, team: 1, channels: ['facebook', 'website'], pro: false },
  business: { name: 'বিজনেস', price: 1999, month: 3000, day: 150, products: 500, team: 3, channels: ['facebook', 'instagram', 'whatsapp', 'telegram', 'website'], pro: true },
  enterprise: { name: 'এন্টারপ্রাইজ', price: 4999, month: 10000, day: 500, products: 1e6, team: 1e6, channels: ['facebook', 'instagram', 'whatsapp', 'telegram', 'website'], pro: true }
};
const PLATFORM_DEFAULTS = { brand: 'GrowUp AI', contact_phone: '', contact_address: '', bkash: '', nagad: '', socials: { website: '', facebook: '', instagram: '', whatsapp: '', youtube: '', linkedin: '' }, trial_days: 7, overage: 0.8, ai_provider: 'demo', ai_model: '', ai_base: '', stt_model: '', prices: { starter: 999, business: 1999, enterprise: 4999 } };
const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
function platform() { const r = get("SELECT v FROM platform WHERE k='config'"); const c = { ...PLATFORM_DEFAULTS, ...parse(r?.v, {}) }; c.prices = { ...PLATFORM_DEFAULTS.prices, ...c.prices }; c.socials = { ...PLATFORM_DEFAULTS.socials, ...c.socials }; return c; }
function platformSecrets() { return decrypt(get("SELECT v FROM platform WHERE k='secrets'")?.v); }
const setPlatform = (k, v) => run('INSERT INTO platform(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v);
const plan = shop => { const p = PLANS[shop.plan] || PLANS.starter; return { ...p, price: platform().prices[shop.plan] ?? p.price }; };

const SHOP_DEFAULTS = {
  ai_enabled: true, honor: 'স্যার', assistant: '', intro: '', policy: '', hours_mode: 'always', open: '09:00', close: '22:00', overage: 'stop',
  delivery: {
    inside: { label: 'ঢাকার ভেতরে', fee: 60, days: '১-২ দিন', keys: 'ঢাকা, dhaka, ধানমন্ডি, dhanmondi, মিরপুর, mirpur, উত্তরা, uttara, গুলশান, gulshan, বনানী, banani, মোহাম্মদপুর, mohammadpur, বাড্ডা, badda, রামপুরা, rampura, খিলগাঁও, khilgaon, যাত্রাবাড়ী, jatrabari, বসুন্ধরা, bashundhara' },
    near: { label: 'ঢাকার আশেপাশে', fee: 100, days: '২-৩ দিন', keys: 'সাভার, savar, গাজীপুর, gazipur, নারায়ণগঞ্জ, narayanganj, কেরানীগঞ্জ, keraniganj, টঙ্গী, tongi' },
    outside: { label: 'ঢাকার বাইরে', fee: 120, days: '৩-৫ দিন', keys: '' }
  },
  comment_reply: true, comment_text: 'ধন্যবাদ! বিস্তারিত আপনার ইনবক্সে পাঠানো হয়েছে।', followup: false, followup_hours: 4, followup_text: 'আপনার পছন্দের প্রোডাক্টটি এখনো স্টকে আছে। অর্ডার করতে নাম, মোবাইল নম্বর ও ঠিকানা লিখে দিন।',
  pixel: '', daily_report: true, tg_chat: '', store_note: '', pay_number: ''
};
function shopSettings(shop) { const s = parse(shop.settings, {}); const d = SHOP_DEFAULTS.delivery, x = s.delivery || {}; return { ...SHOP_DEFAULTS, ...s, delivery: { inside: { ...d.inside, ...x.inside }, near: { ...d.near, ...x.near }, outside: { ...d.outside, ...x.outside } } }; }
const shopSecrets = shop => decrypt(shop.secrets);

const now = () => Date.now();
const DAY = 864e5, TZ = 6 * 36e5; // Asia/Dhaka
const dhaka = (t = now()) => new Date(t + TZ).toISOString();
const dayKey = t => dhaka(t).slice(0, 10);
const BN = '০১২৩৪৫৬৭৮৯';
const enDigits = s => String(s ?? '').replace(/[০-৯]/g, c => BN.indexOf(c));
const bn = n => Number(n || 0).toLocaleString('en-IN').replace(/\d/g, c => BN[c]);
const taka = n => '৳' + bn(n);
function phoneOf(s) { const m = enDigits(s).replace(/(\d)[\s-]+(?=\d)/g, '$1').match(/(?:\+?88)?(01[3-9]\d{8})(?!\d)/); return m ? m[1] : ''; }

function hashPass(p) { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + crypto.scryptSync(p, s, 64).toString('hex'); }
function checkPass(p, h) { const [s, k] = h.split(':'); return crypto.timingSafeEqual(Buffer.from(k, 'hex'), crypto.scryptSync(p, Buffer.from(s, 'hex'), 64)); }
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

module.exports = { db, all, get, run, tx, DATA_DIR, encrypt, decrypt, PLANS, PLATFORM_DEFAULTS, SHOP_DEFAULTS, parse, platform, platformSecrets, setPlatform, plan, shopSettings, shopSecrets, now, DAY, dhaka, dayKey, enDigits, bn, taka, phoneOf, hashPass, checkPass, sha };
