(() => {
  const D = JSON.parse(document.getElementById('data').textContent), key = 'cart-' + D.slug, bn = n => Number(n).toLocaleString('en-IN').replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]), tk = n => '৳' + bn(n), esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  let cart = []; try { cart = JSON.parse(localStorage.getItem(key)) || []; } catch {}
  let ad = ''; const q = new URLSearchParams(location.search); try { ad = q.get('utm_content') || q.get('utm_campaign') || q.get('ad') || sessionStorage.getItem('ad') || ''; sessionStorage.setItem('ad', ad); } catch {}
  const P = id => D.products.find(p => p.id === id); cart = cart.filter(i => P(i.product_id)?.stock > 0);
  const dlg = document.getElementById('cart'), save = () => { try { localStorage.setItem(key, JSON.stringify(cart)); } catch {} document.getElementById('cartN').textContent = bn(cart.reduce((a, i) => a + i.qty, 0)); };
  const sum = () => cart.reduce((a, i) => a + P(i.product_id).price * i.qty, 0);
  if (D.pixel) { /* Meta Pixel */ const n = window.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; window._fbq = n; n.push = n; n.loaded = true; n.version = '2.0'; n.queue = []; const s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js'; document.head.append(s); n('init', D.pixel); n('track', 'PageView'); }
  const track = (e, v, items) => window.fbq?.('track', e, { value: v, currency: 'BDT', content_type: 'product', content_ids: items });
  const one = D.one && P(D.one), buy = document.getElementById('buy');
  if (one) {
    track('ViewContent', one.price, [one.id]); const vs = one.variants.split(',').map(v => v.trim()).filter(Boolean);
    buy.innerHTML = one.stock < 1 ? '<p class="tag bad">এখন স্টকে নেই</p>' : `${vs.length ? `<fieldset style="border:0;padding:0;margin:0"><legend style="margin-bottom:6px">বাছাই করুন</legend><div class="chips">${vs.map((v, i) => `<label><input type="radio" name="v" value="${esc(v)}" ${i ? '' : 'checked'}><span>${esc(v)}</span></label>`).join('')}</div></fieldset>` : ''}<div class="row gap"><button class="btn" id="now">অর্ডার করুন</button><button class="btn alt" id="add">কার্টে রাখুন</button></div>`;
    const add = () => { const v = buy.querySelector('[name=v]:checked')?.value || '', f = cart.find(i => i.product_id === one.id && i.variant === v); if (f) f.qty = Math.min(f.qty + 1, one.stock); else cart.push({ product_id: one.id, variant: v, qty: 1 }); save(); track('AddToCart', one.price, [one.id]); };
    buy.querySelector('#now')?.addEventListener('click', () => { add(); show(); }); buy.querySelector('#add')?.addEventListener('click', e => { add(); e.target.textContent = 'কার্টে রাখা হয়েছে'; });
  }
  function show() {
    const old = Object.fromEntries(dlg.querySelector('form') ? new FormData(dlg.querySelector('form')) : []);
    dlg.innerHTML = cart.length ? `<h2>আপনার অর্ডার</h2><ul class="list">${cart.map((i, n) => `<li class="row between"><span>${esc(P(i.product_id).name)} ${i.variant ? '(' + esc(i.variant) + ')' : ''}<br><b>${tk(P(i.product_id).price * i.qty)}</b></span><span class="row"><button class="btn alt small" data-n="${n}" data-d="-1" aria-label="কমান">−</button>${bn(i.qty)}<button class="btn alt small" data-n="${n}" data-d="1" aria-label="বাড়ান">+</button></span></li>`).join('')}</ul><p><b>প্রোডাক্টের দাম ${tk(sum())}</b><br><span class="muted">ডেলিভারি চার্জ ঠিকানা অনুযায়ী যোগ হবে: ${D.zones.map(z => esc(z.label) + ' ' + tk(z.fee)).join(', ')}</span></p><form><label>নাম<input name="name" required autocomplete="name"></label><label>মোবাইল নম্বর<input name="phone" required inputmode="tel" autocomplete="tel" placeholder="01XXXXXXXXX"></label><label>পুরো ঠিকানা<textarea name="address" required autocomplete="street-address" placeholder="বাসা/রোড, এলাকা, থানা, জেলা"></textarea></label>${D.pay ? `<label>bKash/Nagad TrxID (আগে টাকা পাঠালে)<small>নম্বর: ${esc(D.pay)}। না পাঠালে খালি রাখুন, পণ্য হাতে পেয়ে টাকা দেবেন।</small><input name="trxid" autocapitalize="characters"></label>` : ''}<p role="alert" class="tag bad" hidden></p><div class="row"><button class="btn">অর্ডার পাঠান</button><button type="button" class="btn alt" data-x>বন্ধ করুন</button></div></form>` : '<h2>কার্ট খালি</h2><p>আগে একটি প্রোডাক্ট বাছাই করুন।</p><button class="btn alt" data-x>ঠিক আছে</button>';
    for (const [k, v] of Object.entries(old)) if (dlg.querySelector(`[name=${k}]`)) dlg.querySelector(`[name=${k}]`).value = v; if (!dlg.open) dlg.showModal();
  }
  document.getElementById('cartBtn').onclick = show;
  dlg.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if ('x' in b.dataset) return dlg.close(); if (b.dataset.n) { const i = cart[b.dataset.n]; i.qty = Math.min(i.qty + Number(b.dataset.d), P(i.product_id).stock); if (i.qty < 1) cart.splice(b.dataset.n, 1); save(); show(); } });
  dlg.addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, b = f.querySelector('.btn'), er = f.querySelector('[role=alert]'); b.disabled = true; er.hidden = true;
    try { const r = await fetch(`/api/store/${D.slug}/order`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-app': '1' }, body: JSON.stringify({ ...Object.fromEntries(new FormData(f)), items: cart, ad }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); track('Purchase', j.total, cart.map(i => i.product_id)); cart = []; save(); dlg.innerHTML = `<h2>ধন্যবাদ, অর্ডার পেয়েছি</h2><p>অর্ডার নম্বর <b>${esc(j.no)}</b><br>ডেলিভারি ${tk(j.delivery)}<br>মোট <b>${tk(j.total)}</b></p><p>দোকান থেকে ফোন করে নিশ্চিত করা হবে।</p><button class="btn" data-x>ঠিক আছে</button>`; }
    catch (x) { er.textContent = x.message; er.style.whiteSpace = 'normal'; er.hidden = false; b.disabled = false; }
  });
  save();
})();
