'use strict';
// Incoming and outgoing messages for Facebook, Instagram, WhatsApp, Telegram and the website chat box.
const D = require('./db'), AI = require('./ai');
const { all, get, run, now } = D;
const GRAPH = process.env.GRAPH_BASE || `https://graph.facebook.com/${process.env.GRAPH_VERSION || 'v26.0'}`;
const TG = process.env.TELEGRAM_BASE || 'https://api.telegram.org';

async function call(url, body, token, method) {
  const r = await fetch(url, { method: method || (body ? 'POST' : 'GET'), headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error || j.ok === false) throw new Error(j.error?.message || j.description || 'HTTP ' + r.status);
  return j;
}
const cut = (s, n) => { const a = []; s = String(s); while (s.length > n) { let i = s.lastIndexOf('\n', n); if (i < n / 2) i = s.lastIndexOf(' ', n); if (i < n / 2) i = n; a.push(s.slice(0, i)); s = s.slice(i).trim(); } if (s) a.push(s); return a; };

async function send(shop, conv, text) {
  const s = D.shopSecrets(shop); let id = null;
  if (conv.channel === 'website' || conv.channel === 'test' || conv.channel === 'demo') return null;
  if (conv.channel === 'facebook' || conv.channel === 'instagram') for (const t of cut(text, conv.channel === 'instagram' ? 900 : 1900)) id = (await call(`${GRAPH}/${shop.fb_page}/messages`, { recipient: { id: conv.ext_id }, messaging_type: 'RESPONSE', message: { text: t } }, s.fb_token)).message_id;
  if (conv.channel === 'whatsapp') for (const t of cut(text, 4000)) id = (await call(`${GRAPH}/${shop.wa_id}/messages`, { messaging_product: 'whatsapp', to: conv.ext_id, type: 'text', text: { body: t } }, s.wa_token)).messages?.[0]?.id;
  if (conv.channel === 'telegram') for (const t of cut(text, 4000)) await call(`${TG}/bot${s.tg_token}/sendMessage`, { chat_id: conv.ext_id, text: t });
  return id;
}
// Saves first, then sends; a failed send stays visible in the panel.
async function say(shop, conv, text, who) {
  const id = Number(run('INSERT INTO messages(shop_id,conv_id,who,text,created) VALUES(?,?,?,?,?)', shop.id, conv.id, who, text, now()).lastInsertRowid);
  run('UPDATE convs SET last_text=?, last_at=? WHERE id=?', text.slice(0, 120), now(), conv.id);
  try { const ext = await send(shop, conv, text); if (ext) run('UPDATE OR IGNORE messages SET ext_id=? WHERE id=?', ext, id); }
  catch (e) { run('UPDATE messages SET failed=? WHERE id=?', e.message.slice(0, 200), id); console.error('[send]', conv.channel, e.message); }
  return get('SELECT * FROM messages WHERE id=?', id);
}
async function notifyOwner(shop, text) {
  const chat = D.shopSettings(shop).tg_chat, tok = D.shopSecrets(shop).tg_token;
  if (chat && tok) await call(`${TG}/bot${tok}/sendMessage`, { chat_id: chat, text }).catch(e => console.error('[notify]', e.message));
}

const GRACE = 3 * D.DAY;
const service = shop => shop.blocked ? 'blocked' : now() < shop.expires_at ? 'ok' : now() < shop.expires_at + GRACE ? 'grace' : 'expired';
function usage(shop) {
  const today = D.dayKey(), p = D.plan(shop);
  const month = get('SELECT COALESCE(SUM(n),0) n FROM usage WHERE shop_id=? AND day LIKE ?', shop.id, today.slice(0, 7) + '%').n, day = get('SELECT n FROM usage WHERE shop_id=? AND day=?', shop.id, today)?.n || 0;
  return { month, day, limit: p.month, dayLimit: p.day, extra: Math.max(0, month - p.month) };
}
function openNow(S) {
  if (S.hours_mode !== 'hours') return true;
  const t = D.dhaka().slice(11, 16); return S.open <= S.close ? t >= S.open && t < S.close : t >= S.open || t < S.close;
}

const queue = new Map();
function incoming(m) { // one conversation is answered one message at a time
  const k = `${m.shop.id}|${m.channel}|${m.extId}`, p = (queue.get(k) || Promise.resolve()).then(() => handle(m)).catch(e => { console.error('[in]', e); return null; });
  queue.set(k, p); p.finally(() => { if (queue.get(k) === p) queue.delete(k); }); return p;
}
async function handle({ shop, channel, extId, name = '', text = '', media = null, msgId = null, adRef = '' }) {
  shop = get('SELECT * FROM shops WHERE id=?', shop.id); if (!shop) return null;
  text = String(text).slice(0, 2000); extId = String(extId);
  if (msgId && get('SELECT 1 FROM messages WHERE shop_id=? AND ext_id=?', shop.id, msgId)) return null;
  const trial = channel === 'test' || channel === 'demo';
  if (!trial && !D.plan(shop).channels.includes(channel)) return null;
  run('INSERT OR IGNORE INTO convs(shop_id,channel,ext_id,name) VALUES(?,?,?,?)', shop.id, channel, extId, name);
  let conv = get('SELECT * FROM convs WHERE shop_id=? AND channel=? AND ext_id=?', shop.id, channel, extId);
  const fresh = now() - conv.last_in > D.DAY;
  if (media?.load) { try { Object.assign(media, await media.load()); } catch (e) { console.error('[media]', e.message); } }
  if (media?.kind === 'audio' && media.data && !text) { try { text = await AI.transcribe(media); } catch (e) { console.error('[stt]', e.message); } }
  run('INSERT INTO messages(shop_id,conv_id,who,text,media,ext_id,created) VALUES(?,?,?,?,?,?,?)', shop.id, conv.id, 'customer', text, media ? media.kind : '', msgId, now());
  run('UPDATE convs SET last_text=?, last_at=?, last_in=?, unread=unread+1, followed=0, name=CASE WHEN name=\'\' THEN ? ELSE name END, ad_ref=CASE WHEN ?<>\'\' THEN ? ELSE ad_ref END WHERE id=?', (text || (media?.kind === 'audio' ? 'ভয়েস মেসেজ' : 'ছবি')).slice(0, 120), now(), now(), name, adRef, adRef, conv.id);
  conv = get('SELECT * FROM convs WHERE id=?', conv.id);
  const S = D.shopSettings(shop), sv = service(shop);
  if (sv === 'expired' || sv === 'blocked' || !S.ai_enabled || !conv.ai_on || (!trial && !openNow(S))) return null;
  if (!trial && fresh) {
    const u = usage(shop);
    if ((u.month >= u.limit || u.day >= u.dayLimit) && S.overage === 'stop') { run("UPDATE convs SET needs_human=1, last_in=0, reason='কথোপকথনের লিমিট শেষ' WHERE id=?", conv.id); return null; }
    run('INSERT INTO usage(shop_id,day,n) VALUES(?,?,1) ON CONFLICT(shop_id,day) DO UPDATE SET n=n+1', shop.id, D.dayKey());
    for (const pc of [0.8, 1]) if (u.month + 1 === Math.ceil(u.limit * pc)) notifyOwner(shop, `এই মাসের কথোপকথনের ${D.bn(pc * 100)}% ব্যবহার হয়েছে (${D.bn(u.month + 1)}/${D.bn(u.limit)})।`);
  }
  const was = conv.needs_human;
  const answer = await AI.reply(shop, conv, text, media);
  conv = get('SELECT * FROM convs WHERE id=?', conv.id);
  if (!conv || !conv.ai_on || !answer) return null; // a person took over while the AI was thinking
  const out = await say(shop, conv, answer, 'ai');
  if (conv.needs_human && !was && !trial) notifyOwner(shop, `মানুষ দরকার (${channel}${conv.name ? ', ' + conv.name : ''})\nকারণ: ${conv.reason}\nকাস্টমার: ${text.slice(0, 300)}`);
  return out;
}

async function mediaFrom(url, token) {
  const r = await fetch(url, { headers: token ? { Authorization: 'Bearer ' + token } : {}, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('media ' + r.status);
  const b = Buffer.from(await r.arrayBuffer()); if (b.length > 8e6) throw new Error('media too large');
  return { data: b.toString('base64'), type: (r.headers.get('content-type') || '').split(';')[0] };
}
function metaEvent(body) {
  for (const e of body.entry || []) {
    if (body.object === 'whatsapp_business_account') {
      for (const ch of e.changes || []) {
        const v = ch.value || {}, shop = v.metadata && get('SELECT * FROM shops WHERE wa_id=?', String(v.metadata.phone_number_id)); if (!shop) continue;
        const tok = D.shopSecrets(shop).wa_token;
        for (const m of v.messages || []) {
          const a = m.image || m.audio || m.voice, kind = m.image ? 'image' : a ? 'audio' : null;
          incoming({ shop, channel: 'whatsapp', extId: m.from, name: v.contacts?.[0]?.profile?.name, text: m.text?.body || m.button?.text || m.interactive?.button_reply?.title || m.image?.caption || '', msgId: m.id, adRef: m.referral?.source_id || '', media: kind ? { kind, load: async () => mediaFrom((await call(`${GRAPH}/${a.id}`, null, tok)).url, tok) } : null });
        }
      }
      continue;
    }
    const ig = body.object === 'instagram', shop = get(`SELECT * FROM shops WHERE ${ig ? 'ig_id' : 'fb_page'}=?`, String(e.id)); if (!shop) continue;
    for (const m of e.messaging || []) {
      const channel = ig ? 'instagram' : 'facebook', msg = m.message;
      if (msg?.is_echo) { // a person answered from the Meta inbox: the AI steps back in that chat
        const conv = get('SELECT * FROM convs WHERE shop_id=? AND channel=? AND ext_id=?', shop.id, channel, String(m.recipient?.id));
        if (conv && msg.text && !get('SELECT 1 FROM messages WHERE conv_id=? AND (ext_id=? OR (who<>\'customer\' AND created>? AND instr(text,?)>0))', conv.id, msg.mid, now() - 3e5, msg.text)) {
          run('INSERT OR IGNORE INTO messages(shop_id,conv_id,who,text,ext_id,created) VALUES(?,?,?,?,?,?)', shop.id, conv.id, 'human', msg.text, msg.mid, now());
          run('UPDATE convs SET ai_on=0, needs_human=0, last_text=?, last_at=? WHERE id=?', msg.text.slice(0, 120), now(), conv.id);
        }
        continue;
      }
      if (!msg && !m.postback) continue;
      const a = msg?.attachments?.[0], kind = a?.type === 'image' ? 'image' : a?.type === 'audio' ? 'audio' : null;
      if (!msg?.text && !m.postback && !kind) continue;
      incoming({ shop, channel, extId: m.sender.id, text: msg?.text || m.postback?.title || '', msgId: msg?.mid || m.postback?.mid, adRef: (msg?.referral || m.postback?.referral || m.referral)?.ad_id || '', media: kind && a.payload?.url ? { kind, load: () => mediaFrom(a.payload.url) } : null });
    }
    if (!ig) for (const ch of e.changes || []) if (ch.field === 'feed' && ch.value?.item === 'comment' && ch.value.verb === 'add' && String(ch.value.from?.id) !== String(e.id) && ch.value.message) comment(shop, ch.value).catch(x => console.error('[comment]', x.message));
  }
}
const seen = new Set();
async function comment(shop, v) {
  const S = D.shopSettings(shop);
  if (!S.comment_reply || !S.ai_enabled || !D.plan(shop).pro || ['expired', 'blocked'].includes(service(shop)) || seen.has(v.comment_id)) return;
  seen.add(v.comment_id); if (seen.size > 5000) seen.clear();
  const tok = D.shopSecrets(shop).fb_token;
  run('INSERT OR IGNORE INTO convs(shop_id,channel,ext_id,name) VALUES(?,?,?,?)', shop.id, 'comment', String(v.from.id), v.from.name || '');
  const conv = get("SELECT * FROM convs WHERE shop_id=? AND channel='comment' AND ext_id=?", shop.id, String(v.from.id));
  run("INSERT INTO messages(shop_id,conv_id,who,text,created) VALUES(?,?,'customer',?,?)", shop.id, conv.id, v.message.slice(0, 1000), now());
  const ans = await AI.reply(shop, conv, v.message.slice(0, 1000)); let failed = '';
  try { await call(`${GRAPH}/${shop.fb_page}/messages`, { recipient: { comment_id: v.comment_id }, message: { text: ans.slice(0, 1900) } }, tok); await call(`${GRAPH}/${v.comment_id}/comments`, { message: S.comment_text }, tok); }
  catch (e) { failed = e.message.slice(0, 200); }
  run("INSERT INTO messages(shop_id,conv_id,who,text,failed,created) VALUES(?,?,'ai',?,?,?)", shop.id, conv.id, ans, failed, now());
  run('UPDATE convs SET last_text=?, last_at=?, unread=unread+1 WHERE id=?', v.message.slice(0, 120), now(), conv.id);
}
function telegramEvent(shop, u) {
  const m = u.message; if (!m || m.chat?.type !== 'private') return;
  const tok = D.shopSecrets(shop).tg_token, link = (m.text || '').match(/^\/link\s+(\S+)/);
  if (link) {
    const ok = link[1] === linkCode(shop);
    if (ok) { const s = D.parse(shop.settings, {}); s.tg_chat = String(m.chat.id); run('UPDATE shops SET settings=? WHERE id=?', JSON.stringify(s), shop.id); }
    return call(`${TG}/bot${tok}/sendMessage`, { chat_id: m.chat.id, text: ok ? 'যুক্ত হয়েছে। এখন থেকে অর্ডার ও সতর্কতা এখানে পাবেন।' : 'কোডটি সঠিক নয়।' }).catch(() => {});
  }
  const f = m.photo?.at(-1) || m.voice, kind = m.photo ? 'image' : m.voice ? 'audio' : null;
  incoming({ shop, channel: 'telegram', extId: m.chat.id, name: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' '), text: (m.text || m.caption || '').replace(/^\/start.*/, 'হ্যালো'), msgId: `tg${m.chat.id}:${m.message_id}`,
    media: kind ? { kind, load: async () => { const g = await call(`${TG}/bot${tok}/getFile`, { file_id: f.file_id }); const x = await mediaFrom(`${TG}/file/bot${tok}/${g.result.file_path}`); if (kind === 'image') x.type = 'image/jpeg'; else x.type = 'audio/ogg'; return x; } } : null });
}
const linkCode = shop => D.sha('link' + shop.id + shop.secrets.slice(0, 40)).slice(0, 8);
const tgSecret = shop => D.sha('tg' + D.shopSecrets(shop).tg_token).slice(0, 40);

// Connect a channel from nothing but its token.
async function connect(shop, kind, v, origin) {
  const s = D.shopSecrets(shop), save = () => run('UPDATE shops SET secrets=? WHERE id=?', D.encrypt(s), shop.id);
  const free = (col, id) => { if (id && get(`SELECT 1 FROM shops WHERE ${col}=? AND id<>?`, id, shop.id)) throw Object.assign(new Error('এই অ্যাকাউন্ট অন্য দোকানে যুক্ত আছে'), { user: true }); };
  const need = c => { if (!D.plan(shop).channels.includes(c)) throw Object.assign(new Error('এই চ্যানেলের জন্য বিজনেস প্যাকেজ লাগবে'), { user: true }); };
  if (kind === 'facebook') {
    const token = String(v.token || '').trim(), me = await call(`${GRAPH}/me?fields=id,name,instagram_business_account`, null, token);
    const ig = me.instagram_business_account?.id || null; free('fb_page', me.id); free('ig_id', ig);
    await call(`${GRAPH}/${me.id}/subscribed_apps`, { subscribed_fields: ['messages', 'messaging_postbacks', 'message_echoes', 'messaging_referrals', 'feed'] }, token);
    s.fb_token = token; s.fb_name = me.name; save(); run('UPDATE shops SET fb_page=?, ig_id=? WHERE id=?', me.id, ig, shop.id);
    return `${me.name} যুক্ত হয়েছে${ig ? ', সাথে Instagram ও' : ''}`;
  }
  if (kind === 'whatsapp') {
    need('whatsapp'); const id = String(v.phone_id || '').trim(), token = String(v.token || '').trim(); if (!/^\d+$/.test(id)) throw Object.assign(new Error('Phone number ID সংখ্যা হবে'), { user: true }); free('wa_id', id);
    const me = await call(`${GRAPH}/${id}?fields=display_phone_number,verified_name`, null, token);
    s.wa_token = token; s.wa_name = me.display_phone_number; save(); run('UPDATE shops SET wa_id=? WHERE id=?', id, shop.id); return `${me.display_phone_number} যুক্ত হয়েছে`;
  }
  if (kind === 'telegram') {
    need('telegram'); const token = String(v.token || '').trim(); if (!/^\d+:[\w-]+$/.test(token)) throw Object.assign(new Error('Bot token সঠিক নয়'), { user: true });
    const me = await call(`${TG}/bot${token}/getMe`); s.tg_token = token; s.tg_name = '@' + me.result.username;
    await call(`${TG}/bot${token}/setWebhook`, { url: `${origin}/webhook/telegram/${shop.id}`, secret_token: D.sha('tg' + token).slice(0, 40), allowed_updates: ['message'] });
    save(); return `${s.tg_name} যুক্ত হয়েছে`;
  }
  throw Object.assign(new Error('অজানা চ্যানেল'), { user: true });
}
function disconnect(shop, kind) {
  const s = D.shopSecrets(shop), P = { facebook: ['fb_token', 'fb_name'], whatsapp: ['wa_token', 'wa_name'], telegram: ['tg_token', 'tg_name'], steadfast: ['sf_key', 'sf_secret'], pathao: ['pt_id', 'pt_secret', 'pt_user', 'pt_pass', 'pt_store'], ads: ['ad_account', 'ad_token'] }[kind] || [];
  if (kind === 'telegram' && s.tg_token) call(`${TG}/bot${s.tg_token}/deleteWebhook`, {}).catch(() => {});
  P.forEach(k => delete s[k]); run('UPDATE shops SET secrets=? WHERE id=?', D.encrypt(s), shop.id);
  if (kind === 'facebook') run('UPDATE shops SET fb_page=NULL, ig_id=NULL WHERE id=?', shop.id); if (kind === 'whatsapp') run('UPDATE shops SET wa_id=NULL WHERE id=?', shop.id);
}
module.exports = { incoming, say, notifyOwner, metaEvent, telegramEvent, tgSecret, linkCode, connect, disconnect, usage, service, call, GRAPH, GRACE };
