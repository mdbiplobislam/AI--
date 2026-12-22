(() => {
  const $ = s => document.querySelector(s), mode = document.currentScript.dataset.mode, WA = 'https://wa.me/8801722609225', bn = n => Number(n).toLocaleString('en-IN').replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]), el = (t, x, c) => { const e = document.createElement(t); if (x != null) e.textContent = x; if (c) e.className = c; return e; };
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, cl = x => Math.min(1, Math.max(0, x)), sm = (a, b, x) => { x = cl((x - a) / (b - a)); return x * x * (3 - 2 * x); };
  /* Time of day */
  const hero = $('#hero'), rng = $('#clock'); let last = '';
  function draw() {
    const h = +rng.value, night = sm(18, 20.5, h), sunset = sm(16, 18, h) * (1 - sm(18.6, 20.5, h)), shut = sm(21, 22.2, h);
    $('.s2').style.opacity = sunset; $('.s3').style.opacity = night; hero.classList.toggle('night', night > .5);
    const d = cl((h - 10) / 9); $('#sun').setAttribute('transform', `translate(${400 - d * 30} ${-34 + d * d * 420})`); $('#sun').style.opacity = 1 - sm(18, 19, h);
    const m = cl((h - 19) / 8); $('#moon').setAttribute('transform', `translate(${430 - m * 40} ${10 - m * 44})`); $('#moon').style.opacity = $('#stars').style.opacity = night;
    $('#lamp').style.opacity = .25 + .75 * night; $('#shut').setAttribute('transform', `translate(0 ${-190 * (1 - shut)})`); $('#scr').setAttribute('fill', night > .5 ? '#fff6d8' : '#e0efe8');
    const H = Math.floor(h) % 24, part = H < 4 ? 'রাত' : H < 12 ? 'সকাল' : H < 15 ? 'দুপুর' : H < 18 ? 'বিকাল' : H < 20 ? 'সন্ধ্যা' : 'রাত', t = `${part} ${bn(H % 12 || 12)}টা`, k = t + (shut > .5);
    if (k !== last) { last = k; $('#clk').innerHTML = '<small>সময়</small>'; $('#clk').append(t); rng.setAttribute('aria-valuetext', t); $('#stt').innerHTML = `দোকান: ${shut > .5 ? 'বন্ধ' : 'খোলা'}<br>AI এজেন্ট: <b>উত্তর দিচ্ছে</b>`; }
    const c = (h - 10) % 4.4; $('#b1').classList.toggle('on', c > .5 && c < 4 || h > 26.9); $('#b2').classList.toggle('on', c > 1.5 && c < 4 || h > 26.9);
  }
  let run = !calm; rng.addEventListener('input', () => { run = false; draw(); });
  if (calm) { rng.value = 27; draw(); } else { draw(); let t0; const go = t => { if (!run) return; t0 ??= t; const k = cl((t - t0 - 900) / 9000); rng.value = 10 + 17 * k; draw(); if (k < 1) requestAnimationFrame(go); }; requestAnimationFrame(go); }

  new IntersectionObserver(e => { $('#wa').hidden = e[0].isIntersecting; }).observe($('.time'));
  addEventListener('scroll', () => { if (scrollY < 200) $('#wa').hidden = true; }, { passive: true });

  /* Steps follow the visitor's own chat */
  const steps = [...document.querySelectorAll('#steps li')], tick = $('#tick'), light = n => steps.forEach((s, i) => s.classList.toggle('on', i < n));
  function order(text) {
    const total = text.match(/মোট (৳[০-৯,]+)/)?.[1] || ''; tick.className = 'tick full'; tick.textContent = ''; const b = el('button', 'অ্যাকসেপ্ট', 'btn small'), r = el('div', null, 'row between'), l = el('span'); l.append(el('b', 'নতুন অর্ডার'), el('br'), 'ডেলিভারিসহ মোট ' + total); r.append(l, b); tick.append(r);
    b.onclick = () => { light(4); tick.className = 'tick done'; tick.textContent = ''; tick.append(el('b', 'অ্যাকসেপ্ট হয়েছে'), el('br'), 'এখন এক ক্লিকে Steadfast বা Pathao বুক করা যাবে।'); };
  }
  const box = $('#demo'); let root;
  new MutationObserver((_, o) => { const h = box.firstElementChild; if (!h?.shadowRoot) return; o.disconnect(); root = h.shadowRoot; let n = 0;
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(b => { if (b.classList.contains('u')) { if (n < 1 || n > 2) n = 1; light(n); } else if (!b.classList.contains('t')) { if (/অর্ডার নম্বর TEST/.test(b.textContent)) { n = 3; light(3); order(b.textContent); } else if (n) { n = 2; light(2); } } }))).observe(root.querySelector('.m'), { childList: true });
  }).observe(box, { childList: true });
  $('#auto').onclick = async e => { const b = e.target; if (!root) return; b.disabled = true; const w = ms => new Promise(r => setTimeout(r, ms)); for (const t of ['নীল পাঞ্জাবির দাম কত?', 'L সাইজ দিন, ঢাকায় ডেলিভারি কত?', 'রহিম, 01711111111, বাসা ৫, ধানমন্ডি, ঢাকা']) { const i = root.querySelector('input'); for (let k = 1; k <= t.length; k++) { i.value = t.slice(0, k); if (!calm) await w(28); } await w(250); root.querySelector('form button').click(); await w(2300); } b.disabled = false; b.textContent = 'আবার চালান'; };

  /* Business types */
  const K = { 'পোশাক': ['এই কুর্তিটা M সাইজে আছে?', 'জি আপু, M আছে, দাম ৳৯৫০। কোন রংটা নেবেন, মেরুন না নীল?', 'মেরুন। চট্টগ্রামে কত দিনে যাবে?', '৩ থেকে ৫ দিন, ডেলিভারি ৳১২০। নাম, নম্বর আর ঠিকানা দিন।'], 'কসমেটিকস': ['ভিটামিন সি সিরামটা আছে?', 'জি আপু, স্টকে আছে, দাম ৳৬৮০।', '২টা নিলে মোট কত?', 'দুটির দাম ৳১,৩৬০, ঢাকার ভেতরে ডেলিভারি ৳৬০, মোট ৳১,৪২০।'], 'গ্যাজেট': ['এই ইয়ারবাডে ওয়ারেন্টি আছে?', 'জি স্যার, ৬ মাসের ওয়ারেন্টি। দাম ৳১,৮৫০।', 'কালোটা দিন', 'কালো স্টকে আছে। অর্ডার করতে নাম, নম্বর আর ঠিকানা দিন।'], 'হোমমেড খাবার': ['গরুর আচার কত?', 'জি আপু, ৪০০ গ্রামের বয়াম ৳৪৫০।', 'কাঁচের বয়াম ভাঙবে না তো?', 'বাবল র‍্যাপ আর শক্ত বাক্সে পাঠানো হয়। কয়টি দেব?'], 'বই': ['ইংরেজি গ্রামার বইটা আছে?', 'জি, ২টি কপি আছে, দাম ৳৩২০।', '১টা নেব, নেত্রকোনা', 'ডেলিভারি ৳১২০, মোট ৳৪৪০। নাম, নম্বর আর পুরো ঠিকানা দিন।'], 'বেবি ও কিডস': ['২ বছরের বাচ্চার সেট আছে?', 'জি আপু, ২ থেকে ৩ বছরের সুতি সেট আছে, দাম ৳৫৫০।', 'ছোট হলে বদলানো যাবে?', 'জি, ৩ দিনের মধ্যে অব্যবহৃত অবস্থায় বদলানো যায়।'], 'হোম ডেকোর': ['এই ল্যাম্পের উচ্চতা কত?', '১৮ ইঞ্চি স্যার, দাম ৳১,৪৫০।', 'বাল্ব সাথে দেবেন?', 'জি, একটি ওয়ার্ম বাল্ব সাথে থাকে।'], 'গহনা': ['এই কানের দুলের আসল ছবি আছে?', 'জি আপু, প্রোডাক্টের পেজে দোকানের তোলা ছবি আছে। দাম ৳৩৫০।', '৩ জোড়া নেব', '৩ জোড়া ৳১,০৫০। ঠিকানা দিলে ডেলিভারিসহ মোট জানাচ্ছি।'] };
  const names = Object.keys(K); function kind(n) { [...$('#klist').children].forEach(b => b.setAttribute('aria-pressed', b.textContent === n)); $('#conv').textContent = ''; K[n].forEach((t, i) => { const p = el('p', t, i % 2 ? 'r' : ''); p.style.animationDelay = i * .35 + 's'; $('#conv').append(p); }); }
  names.forEach(n => { const b = el('button', n); b.type = 'button'; b.onclick = () => kind(n); $('#klist').append(b); }); kind(names[0]);
  $('#lab').onsubmit = e => { e.preventDefault(); $('#res').textContent = `শিখে নিয়েছে। পরের কাস্টমারকে AI বলবে: "${$('#ans').value.trim()}"`; };

  /* Brand, packages and links */
  fetch('/api/public').then(r => r.json()).then(c => {
    document.querySelectorAll('[data-brand]').forEach(e => { e.textContent = c.brand; });
    c.plans.forEach(p => { const d = el('div', null, 'plan' + (p.id === 'business' ? ' pick' : '')), pr = el('p', '৳' + bn(p.price), 'price'), ul = el('ul'), a = el('a', 'এই প্যাকেজ নিয়ে কথা বলি', 'btn' + (p.id === 'business' ? '' : ' alt')); pr.append(el('small', ' /মাস')); a.href = `${WA}?text=${encodeURIComponent(`আসসালামু আলাইকুম, ${c.brand} এর ${p.name} প্যাকেজ সম্পর্কে জানতে চাই।`)}`; a.target = '_blank'; a.rel = 'noopener';
      [p.pro ? 'Facebook, Instagram, WhatsApp, Telegram ও ওয়েবসাইট' : '১টি Facebook পেজ ও ওয়েবসাইট চ্যাট', `মাসে ${bn(p.month)} কথোপকথন (দিনে ${bn(p.day)})`, p.products > 1e5 ? 'যত খুশি প্রোডাক্ট' : `${bn(p.products)}টি প্রোডাক্ট`, p.team > 1e5 ? 'যত খুশি টিম মেম্বার' : `${bn(p.team)} জন টিম মেম্বার`, ...(p.pro ? ['কুরিয়ার বুকিং', 'কমেন্টে অটো-রিপ্লাই', 'WooCommerce ও Shopify'] : ['অর্ডার ও অনলাইন স্টোর'])].forEach(t => ul.append(el('li', t))); d.append(el('h3', p.name), pr, ul, a); $('#planList').append(d); });
    const L = { website: 'ওয়েবসাইট', facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube', linkedin: 'LinkedIn' }; for (const k in L) if (/^https?:\/\//.test(c.socials[k] || '')) { const a = el('a', L[k]); a.href = c.socials[k]; a.target = '_blank'; a.rel = 'noopener'; $('#socials').append(a); }
  });
  $('#applyForm').onsubmit = async e => {
    e.preventDefault(); const f = e.target, v = Object.fromEntries(new FormData(f)), m = $('#applyMsg');
    if (mode === 'static') { const u = `${WA}?text=${encodeURIComponent(`আসসালামু আলাইকুম, GrowUp AI নিয়ে জানতে চাই।\nনাম: ${v.name}\nমোবাইল: ${v.phone}\nদোকান: ${v.shop}\nধরন: ${v.type}`)}`; const w = window.open(u, '_blank'); if (w) w.opener = null; else location.href = u; m.textContent = 'WhatsApp খুলেছে। সেখানে "Send" চাপলে মেসেজ যাবে।'; return; }
    try { const r = await fetch('/api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-app': '1' }, body: JSON.stringify(v) }), j = await r.json(); m.textContent = r.ok ? 'আবেদন পেয়েছি। শিগগির ফোন করব।' : j.error; if (r.ok) f.reset(); } catch { m.textContent = 'পাঠানো যায়নি, আবার চেষ্টা করুন।'; }
  };
})();
