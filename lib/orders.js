'use strict';
// Orders, customers, risk check and couriers. Prices and totals are always worked out here, never by the AI.
const D = require('./db');
const { all, get, run, tx, now } = D;

function zoneOf(settings, address) {
  const a = D.enDigits(address).toLowerCase();
  const hit = z => settings.delivery[z].keys.split(',').map(k => k.trim().toLowerCase()).filter(Boolean).some(k => a.includes(k));
  return hit('near') ? 'near' : hit('inside') ? 'inside' : 'outside';
}
function risk(shopId, phone) {
  const r = get(`SELECT COUNT(*) total, SUM(status='delivered') ok, SUM(status='returned') back, SUM(status='cancelled') cancelled, SUM(status='new') pending FROM orders WHERE shop_id=? AND phone=?`, shopId, phone);
  const back = r.back || 0, ok = r.ok || 0, canc = r.cancelled || 0;
  let level = 'new', text = 'এই নম্বরের আগের কোনো রেকর্ড নেই';
  if (ok + back + canc) {
    const bad = back + canc * 0.5, rate = bad / (ok + bad || 1);
    level = back >= 2 || (rate >= 0.5 && bad >= 1) ? 'high' : back || rate >= 0.25 ? 'medium' : 'low';
    text = `ডেলিভারি ${D.bn(ok)}, ফেরত ${D.bn(back)}, বাতিল ${D.bn(canc)}`;
  }
  return { level, text, pending: r.pending || 0 };
}
function fail(m) { const e = new Error(m); e.user = true; throw e; }

function createOrder(shop, o) {
  const S = D.shopSettings(shop);
  const phone = D.phoneOf(o.phone), name = String(o.name || '').trim().slice(0, 80), address = String(o.address || '').trim().slice(0, 300);
  if (name.length < 2) fail('নাম দিন');
  if (!phone) fail('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন');
  if (address.length < 8) fail('পুরো ঠিকানা দিন (বাসা/রোড, এলাকা, জেলা)');
  if (!Array.isArray(o.items) || !o.items.length || o.items.length > 30) fail('প্রোডাক্ট বাছাই করুন');
  const need = {};
  const items = o.items.map(i => {
    const p = get('SELECT * FROM products WHERE id=? AND shop_id=? AND active=1', Number(i.product_id) || 0, shop.id);
    if (!p) fail('প্রোডাক্টটি পাওয়া যায়নি');
    const qty = Math.floor(Number(i.qty) || 1);
    if (qty < 1 || qty > 100) fail('পরিমাণ সঠিক নয়');
    need[p.id] = (need[p.id] || 0) + qty;
    if (need[p.id] > p.stock) fail(p.stock > 0 ? `${p.name} স্টকে আছে মাত্র ${D.bn(p.stock)}টি` : `${p.name} এখন স্টকে নেই`);
    const vs = p.variants.split(',').map(v => v.trim()).filter(Boolean);
    const v = vs.find(x => x.toLowerCase() === String(i.variant || '').trim().toLowerCase()) || '';
    if (vs.length && !v) fail(`${p.name} এর সাইজ/ধরন বাছাই করুন: ${vs.join(', ')}`);
    return { id: p.id, name: p.name, variant: v, qty, price: p.price };
  });
  const zone = zoneOf(S, address), subtotal = items.reduce((a, i) => a + i.price * i.qty, 0), delivery = Number(S.delivery[zone].fee) || 0;
  if (['test', 'demo'].includes(o.channel)) return { no: 'TEST-1001', items: JSON.stringify(items), subtotal, delivery, total: subtotal + delivery, test: true };
  const json = JSON.stringify(items);
  const dup = get("SELECT * FROM orders WHERE shop_id=? AND phone=? AND items=? AND status='new' AND created>?", shop.id, phone, json, now() - 6e5);
  if (dup) return { ...dup, duplicate: true };
  const trx = String(o.trxid || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  const order = tx(() => {
    run(`INSERT INTO customers(shop_id,phone,name,address,created) VALUES(?,?,?,?,?) ON CONFLICT(shop_id,phone) DO UPDATE SET name=excluded.name,address=excluded.address`, shop.id, phone, name, address, now());
    const c = get('SELECT id FROM customers WHERE shop_id=? AND phone=?', shop.id, phone);
    const id = Number(run(`INSERT INTO orders(shop_id,no,conv_id,customer_id,name,phone,address,zone,items,subtotal,delivery,total,channel,trxid,ad_ref,note,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      shop.id, 'tmp' + now() + Math.random(), o.conv_id || null, c.id, name, phone, address, zone, json, subtotal, delivery, subtotal + delivery, o.channel || 'website', trx, o.ad_ref || '', String(o.note || '').slice(0, 300), now()).lastInsertRowid);
    const n = get('SELECT COUNT(*) n FROM orders WHERE shop_id=?', shop.id).n;
    run('UPDATE orders SET no=? WHERE id=?', 'A' + (1000 + n), id);
    if (o.conv_id) run('UPDATE convs SET customer_id=?, name=CASE WHEN name=\'\' THEN ? ELSE name END WHERE id=? AND shop_id=?', c.id, name, o.conv_id, shop.id);
    return get('SELECT * FROM orders WHERE id=?', id);
  });
  notifyOrder(shop, order).catch(() => {});
  return order;
}
async function notifyOrder(shop, o) {
  const r = risk(shop.id, o.phone), items = JSON.parse(o.items);
  await require('./channels').notifyOwner(shop, `নতুন অর্ডার ${o.no}\n${items.map(i => `${i.name}${i.variant ? ' (' + i.variant + ')' : ''} x ${D.bn(i.qty)}`).join('\n')}\nমোট ${D.taka(o.total)}\n${o.name}, ${o.phone}\n${o.address}${r.level === 'high' ? '\nসতর্কতা: এই নম্বরে ফেরতের ইতিহাস আছে (' + r.text + ')' : ''}\n\nপ্যানেলে গিয়ে অ্যাকসেপ্ট করুন।`);
}

const HELD = ['accepted', 'shipped', 'delivered'];
const NEXT = { new: ['accepted', 'cancelled'], accepted: ['shipped', 'cancelled'], shipped: ['delivered', 'returned'], delivered: ['returned'], returned: [], cancelled: ['new'] };
function setStatus(shop, id, status) {
  return tx(() => {
    const o = get('SELECT * FROM orders WHERE id=? AND shop_id=?', id, shop.id);
    if (!o) fail('অর্ডার পাওয়া যায়নি');
    if (o.status === status) return o;
    if (!NEXT[o.status]?.includes(status)) fail('এই অবস্থা থেকে সরাসরি পরিবর্তন করা যায় না');
    const was = HELD.includes(o.status), is = HELD.includes(status);
    for (const i of JSON.parse(o.items)) {
      if (is && !was) { if (!run('UPDATE products SET stock=stock-? WHERE id=? AND shop_id=? AND stock>=?', i.qty, i.id, shop.id, i.qty).changes) fail(`${i.name} এর স্টক যথেষ্ট নেই`); }
      if (was && !is) run('UPDATE products SET stock=stock+?, low_sent=0 WHERE id=? AND shop_id=?', i.qty, i.id, shop.id);
    }
    run('UPDATE orders SET status=? WHERE id=?', status, id);
    return get('SELECT * FROM orders WHERE id=?', id);
  });
}

async function jfetch(url, opt = {}) {
  const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(20000) });
  const t = await r.text(); const j = D.parse(t, null);
  if (!r.ok || !j) { const m = j?.message || j?.error?.message || `HTTP ${r.status}`; fail(typeof m === 'string' ? m : JSON.stringify(m)); }
  return j;
}
const SF = process.env.STEADFAST_BASE || 'https://portal.packzy.com/api/v1';
const PT = process.env.PATHAO_BASE || 'https://api-hermes.pathao.com';
const sfHead = s => ({ 'Api-Key': s.sf_key, 'Secret-Key': s.sf_secret, 'Content-Type': 'application/json' });
async function pathaoToken(s) {
  const j = await jfetch(PT + '/aladdin/api/v1/issue-token', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ client_id: s.pt_id, client_secret: s.pt_secret, username: s.pt_user, password: s.pt_pass, grant_type: 'password' }) });
  return j.access_token;
}
const booking = new Set();
async function book(shop, id, courier) {
  const o = get('SELECT * FROM orders WHERE id=? AND shop_id=?', id, shop.id);
  if (!o) fail('অর্ডার পাওয়া যায়নি');
  if (o.status !== 'accepted') fail('আগে অর্ডার অ্যাকসেপ্ট করুন');
  if (o.consignment) fail('এই অর্ডার আগেই বুক করা হয়েছে');
  if (booking.has(id)) fail('বুকিং চলছে, একটু অপেক্ষা করুন');
  booking.add(id);
  try {
    const s = D.shopSecrets(shop), items = JSON.parse(o.items), cod = o.paid ? 0 : o.total, desc = items.map(i => `${i.name} ${i.variant} x${i.qty}`).join(', ').slice(0, 250);
    let cid, track;
    if (courier === 'steadfast') {
      if (!s.sf_key || !s.sf_secret) fail('আগে "কানেকশন" থেকে Steadfast কী বসান');
      const j = await jfetch(SF + '/create_order', { method: 'POST', headers: sfHead(s), body: JSON.stringify({ invoice: `${shop.slug}-${o.no}`, recipient_name: o.name, recipient_phone: o.phone, recipient_address: o.address, cod_amount: cod, note: desc }) });
      if (!j.consignment) fail(j.message || (j.errors && JSON.stringify(j.errors)) || 'Steadfast বুকিং হয়নি');
      cid = j.consignment.consignment_id; track = j.consignment.tracking_code;
    } else if (courier === 'pathao') {
      if (!s.pt_id || !s.pt_store) fail('আগে "কানেকশন" থেকে Pathao তথ্য বসান');
      const j = await jfetch(PT + '/aladdin/api/v1/orders', { method: 'POST', headers: { Authorization: 'Bearer ' + await pathaoToken(s), 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ store_id: Number(s.pt_store), merchant_order_id: `${shop.slug}-${o.no}`, recipient_name: o.name, recipient_phone: o.phone, recipient_address: o.address, delivery_type: 48, item_type: 2, item_quantity: items.reduce((a, i) => a + i.qty, 0), item_weight: 0.5, item_description: desc, amount_to_collect: cod }) });
      if (!j.data?.consignment_id) fail(j.message || 'Pathao বুকিং হয়নি');
      cid = track = j.data.consignment_id;
    } else fail('কুরিয়ার বাছাই করুন');
    run("UPDATE orders SET courier=?, consignment=?, tracking=?, status='shipped' WHERE id=?", courier, String(cid), String(track || cid), id);
    return get('SELECT * FROM orders WHERE id=?', id);
  } finally { booking.delete(id); }
}
async function syncCourier(shop) {
  const s = D.shopSecrets(shop); let tok, n = 0;
  for (const o of all("SELECT * FROM orders WHERE shop_id=? AND status='shipped' AND consignment<>'' ORDER BY id DESC LIMIT 100", shop.id)) {
    try {
      let v = '';
      if (o.courier === 'steadfast') v = (await jfetch(`${SF}/status_by_cid/${encodeURIComponent(o.consignment)}`, { headers: sfHead(s) })).delivery_status || '';
      else { tok ||= await pathaoToken(s); v = (await jfetch(`${PT}/aladdin/api/v1/orders/${encodeURIComponent(o.consignment)}/info`, { headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } })).data?.order_status || ''; }
      v = v.toLowerCase();
      if (/approval|pending/.test(v)) continue;
      if (/^(partial_)?delivered$/.test(v)) { setStatus(shop, o.id, 'delivered'); n++; } else if (/cancel|return/.test(v)) { setStatus(shop, o.id, 'returned'); n++; }
    } catch { /* one parcel failing must not stop the rest */ }
  }
  return n;
}
const STATUS_BN = { new: 'নতুন, দোকানের অনুমোদনের অপেক্ষায়', accepted: 'গ্রহণ করা হয়েছে, পার্সেল তৈরি হচ্ছে', shipped: 'কুরিয়ারে আছে', delivered: 'ডেলিভারি হয়ে গেছে', returned: 'ফেরত এসেছে', cancelled: 'বাতিল' };
function findOrder(shop, q) {
  const phone = D.phoneOf(q), no = D.enDigits(q).toUpperCase().match(/A\d{4,}/)?.[0];
  return no ? get('SELECT * FROM orders WHERE shop_id=? AND no=?', shop.id, no) : phone ? get('SELECT * FROM orders WHERE shop_id=? AND phone=? ORDER BY id DESC', shop.id, phone) : null;
}
module.exports = { createOrder, setStatus, book, syncCourier, risk, zoneOf, findOrder, STATUS_BN, jfetch, fail };
