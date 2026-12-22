const bn = n => Number(n).toLocaleString('en-IN').replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]), el = (t, x, c) => { const e = document.createElement(t); if (x != null) e.textContent = x; if (c) e.className = c; return e; };
fetch('/api/public').then(r => r.json()).then(c => {
  document.querySelectorAll('[data-brand]').forEach(e => { e.textContent = c.brand; }); document.title = c.brand + ' | অনলাইন দোকানের বাংলা AI সেলস এজেন্ট'; 
  const names = { facebook: 'Facebook', instagram: 'Instagram', whatsapp: 'WhatsApp', telegram: 'Telegram' };
  c.plans.forEach(p => {
    const d = el('div', null, 'plan' + (p.id === 'business' ? ' pick' : '')), pr = el('p', '৳' + bn(p.price), 'price'), ul = el('ul'); pr.append(el('small', ' /মাস')); d.append(el('h3', p.name), pr);
    [p.channels.length > 2 ? Object.values(names).join(', ') + ' ও ওয়েবসাইট' : '১টি Facebook পেজ ও ওয়েবসাইট চ্যাট', `মাসে ${bn(p.month)} কথোপকথন (দিনে ${bn(p.day)})`, p.products > 1e5 ? 'যত খুশি প্রোডাক্ট' : `${bn(p.products)}টি প্রোডাক্ট`, p.team > 1e5 ? 'যত খুশি টিম মেম্বার' : `${bn(p.team)} জন টিম মেম্বার`, ...(p.pro ? ['কুরিয়ার বুকিং', 'কমেন্টে অটো-রিপ্লাই', 'WooCommerce ও Shopify'] : ['অর্ডার ও অনলাইন স্টোর'])].forEach(t => ul.append(el('li', t))); d.append(ul); document.getElementById('planList').append(d);
  });
  const label = { website: 'ওয়েবসাইট', facebook: 'Facebook', instagram: 'Instagram', whatsapp: 'WhatsApp', youtube: 'YouTube', linkedin: 'LinkedIn' };
  Object.entries(c.socials).forEach(([k, v]) => { if (/^https?:\/\//.test(v)) { const a = el('a', label[k]); a.href = v; a.rel = 'noopener'; a.target = '_blank'; document.getElementById('socials').append(a); } });
});
