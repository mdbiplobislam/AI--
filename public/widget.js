/* Website chat box. Add to any site: <script src="https://YOUR-DOMAIN/widget.js" data-shop="SHOP" async></script> */
(function () {
  var me = document.currentScript || document.querySelector('script[data-shop]'), shop = me.dataset.shop, base = new URL(me.src).origin, demo = me.dataset.demo === '1', mount = me.dataset.mount && document.querySelector(me.dataset.mount);
  var url = base + '/api/w/' + shop, key = 'chat-' + shop + (demo ? '-demo' : ''), cid = '';
  try { cid = demo ? '' : localStorage.getItem(key) || ''; } catch (e) {}
  if (!/^[a-f0-9]{32}$/.test(cid)) { cid = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (b) { return b.toString(16).padStart(2, '0'); }).join(''); try { if (!demo) localStorage.setItem(key, cid); } catch (e) {} }
  var host = document.createElement('div'), r = host.attachShadow({ mode: 'open' }), last = 0, open = !!mount, sending = false, timer;
  if (mount) host.style.cssText = 'display:block;height:100%';
  r.innerHTML = '<style>:host{all:initial}*{box-sizing:border-box;font-family:"Anek Bangla",system-ui,sans-serif}[hidden]{display:none!important}' +
    '.fab{position:fixed;right:18px;bottom:18px;z-index:2147483000;background:#0a6b4f;color:#fff;border:0;border-radius:28px;padding:0 22px;height:54px;font-size:18px;font-weight:700;cursor:pointer;box-shadow:0 4px 16px #0004}' +
    '.box{display:flex;flex-direction:column;background:#fff;color:#10261e;overflow:hidden;height:100%}.box.float{position:fixed;right:18px;bottom:18px;z-index:2147483001;width:370px;height:min(560px,calc(100dvh - 36px));border-radius:14px;box-shadow:0 8px 40px #0005}' +
    '.h{background:#e0efe8;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;font-size:18px;font-weight:700}.h small{display:block;font-weight:400;font-size:15px;color:#3f584e}.x{background:none;border:1px solid #0a6b4f;color:#0a6b4f;border-radius:8px;height:40px;padding:0 12px;font-size:16px;cursor:pointer}' +
    '.m{flex:1;overflow:auto;padding:14px;background:#eef3f0}.b{max-width:82%;width:fit-content;padding:9px 13px;border-radius:12px;margin:0 0 9px;background:#fff;font-size:17px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}.b.u{margin-left:auto;background:#0a6b4f;color:#fff}.b.t{color:#546860}' +
    '.q{display:flex;gap:7px;flex-wrap:wrap;padding:10px 12px 0}.q button{border:1px solid #0a6b4f;color:#0a6b4f;background:#fff;border-radius:8px;padding:7px 11px;font-size:16px;cursor:pointer}form{display:flex;gap:8px;padding:12px;margin:0}input{flex:1;min-width:0;border:1px solid #b3c3bb;border-radius:8px;padding:0 12px;height:46px;font-size:17px;color:#10261e;background:#fff}form button{background:#0a6b4f;color:#fff;border:0;border-radius:8px;padding:0 16px;font-size:17px;font-weight:700;cursor:pointer}' +
    ':focus-visible{outline:3px solid #f2ab1d;outline-offset:1px}@media(max-width:480px){.box.float{right:0;bottom:0;width:100%;height:100dvh;border-radius:0}}</style>' +
    '<button class="fab">চ্যাট করুন</button><div class="box" role="region" aria-label="চ্যাট"><div class="h"><span><span class="n"></span><small>AI সহকারী, সাথে সাথে উত্তর</small></span><button class="x">বন্ধ</button></div><div class="m" aria-live="polite"></div><div class="q"></div><form><input aria-label="মেসেজ লিখুন" placeholder="মেসেজ লিখুন" maxlength="1000" autocomplete="off"><button>পাঠান</button></form></div>';
  var $ = function (s) { return r.querySelector(s); }, box = $('.box'), fab = $('.fab'), list = $('.m'), inp = $('input');
  function bubble(t, c) { var d = document.createElement('div'); d.className = 'b ' + c; d.textContent = t; list.appendChild(d); list.scrollTop = list.scrollHeight; return d; }
  function show() { box.hidden = !open; fab.hidden = open || !!mount; $('.x').hidden = !!mount; clearInterval(timer); if (open && !mount) { load(); timer = setInterval(load, 5000); } }
  function take(j) { (j.messages || []).forEach(function (m) { if (m.id > last) { last = m.id; bubble(m.text || 'ছবি', m.who === 'customer' ? 'u' : ''); } }); }
  function load() { if (sending || document.hidden) return; fetch(url + '?cid=' + cid + '&after=' + last).then(function (x) { return x.json(); }).then(function (j) { if (!sending) take(j); }).catch(function () {}); }
  function send(t) {
    t = t.trim(); if (!t || sending) return; sending = true; $('.q').textContent = ''; inp.value = ''; var mine = bubble(t, 'u'), w = bubble('লিখছে...', 't');
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid: cid, text: t, after: last, demo: demo ? 1 : undefined }) }).then(function (x) { return x.json(); }).then(function (j) { w.remove(); if (j.error) return bubble(j.error, 't'); mine.remove(); take(j); if (!j.messages.some(function (m) { return m.who !== 'customer'; })) bubble('মেসেজ পৌঁছেছে। শিগগির উত্তর পাবেন।', 't'); }).catch(function () { w.remove(); bubble('মেসেজ যায়নি। ইন্টারনেট দেখে আবার পাঠান।', 't'); }).finally(function () { sending = false; });
  }
  $('form').addEventListener('submit', function (e) { e.preventDefault(); send(inp.value); }); fab.onclick = function () { open = true; show(); inp.focus(); }; $('.x').onclick = function () { open = false; show(); fab.focus(); };
  fetch(url).then(function (x) { return x.ok ? x.json() : Promise.reject(); }).then(function (j) {
    $('.n').textContent = j.assistant || j.name; (mount || document.body).appendChild(host); show();
    if (!last) { bubble('আসসালামু আলাইকুম! ' + j.name + ' এ স্বাগতম। কী খুঁজছেন, লিখুন।', ''); }
    (demo ? ['নীল পাঞ্জাবির দাম কত?', 'jamdani saree ache?', 'ডেলিভারি চার্জ কত?'] : ['কী কী আছে?', 'ডেলিভারি চার্জ কত?', 'আমার অর্ডার কোথায়?']).forEach(function (t) { var b = document.createElement('button'); b.textContent = t; b.onclick = function () { send(t); }; $('.q').appendChild(b); });
  }).catch(function () {});
})();
