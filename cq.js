/* Crispy Queen POS — shared front-end "backend" (localStorage). Replace CQ.* with API calls later. */
/* If the icon font cannot load, hide icon names (e.g. "visibility") instead of showing them as text */
/* Icon names (e.g. "visibility") stay hidden until the icon font is confirmed loaded, so they never flash as plain text */
(function () {
  const st = document.createElement('style');
  st.textContent = 'html:not(.icons-ok) .material-symbols-outlined{visibility:hidden}' +
    ' input[type="password"]::-ms-reveal{display:none}'; /* hide Edge's built-in eye so only ours shows */
  document.head.appendChild(st);
  if (document.fonts) document.fonts.load('20px "Material Icons Outlined"', 'visibility').then(f => { if (f.length) document.documentElement.classList.add('icons-ok'); else document.documentElement.classList.add('no-icons'); }).catch(() => document.documentElement.classList.add('no-icons'));
})();
const CQ = (() => {
  const L = localStorage, P = 'cq_', DAY = 864e5, DEF_PW = 'CrispyQueen2026!';
  const get = (k, d) => { try { const v = JSON.parse(L.getItem(P + k)); return v ?? d; } catch { return d; } };
  const set = (k, v) => L.setItem(P + k, JSON.stringify(v));
  const $ = id => document.getElementById(id);
  const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sum = a => a.reduce((s, x) => s + x.total, 0);
  const t0 = () => new Date().setHours(0, 0, 0, 0);
    const fd = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const ft = d => new Date(d).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const when = ts => (ts >= t0() ? ft(ts) : fd(ts) + ' · ' + ft(ts));
  const periodOf = ts => (ts >= t0() ? 'daily' : ts >= t0() - 6 * DAY ? 'weekly' : 'monthly');

  /* ---------- data ---------- */
  const orders = () => get('orders', []);
  const live = () => orders().filter(o => !o.voided);
  const nextId = () => '#Order' + String(Math.max(0, ...orders().map(o => parseInt(o.id.replace(/\D/g, ''))) ) + 1).padStart(3, '0');
  const addOrder = (items, total, cash, disc) => {
    const o = { id: nextId(), ts: Date.now(), total, cash, disc, voided: false,
      items: items.map(i => ({ id: i.id, name: i.name, price: i.price, qty: i.qty })) };
    set('orders', [...orders(), o]); return o;
  };
  const voidOrder = id => set('orders', orders().map(o => (o.id === id ? { ...o, voided: true } : o)));

  /* ---------- menu photos ---------- */
  /* Photos are plain files that sit next to the .html pages: chicken.png, porkchop.png, hotdog.png, meatballs.png, embutido.png, burgersteak.png, water.png */
  const MENU_IMG = { 1: 'chicken.png', 2: 'porkchop.png', 3: 'hotdog.png', 4: 'meatballs.png', 5: 'embutido.png', 7: 'burgersteak.png', 8: 'water.png' };
  const NEW_ITEMS = [
    { id: 7, name: 'Burger Steak',  category: 'Beef',   price: 55, available: true, image: 'burgersteak.png' },
    { id: 8, name: 'Bottled Water', category: 'Drinks', price: 15, available: true, image: 'water.png' }
  ];
  /* One-time upgrade for browsers that already have the old menu saved: swap in the local photos and add Burger Steak + Water */
  /* Cashier account shared by cashier-login.html and cashier_settings.html (admin and cashier use the same storage) */
  const DEF_CASHIER = { username: 'cashier', name: 'Cashier', pw: '12345678' };
  function upgradeCashier() { if (!get('cashier')) set('cashier', DEF_CASHIER); }
  function upgradeMenu() {
    upgradeCashier();
    if (get('menu_v3')) return;
    let m = get('menu', []);
    m.forEach(i => { if (MENU_IMG[i.id] && (!i.image || /^https?:/.test(i.image))) i.image = MENU_IMG[i.id]; });
    if (!get('menu_v2')) NEW_ITEMS.forEach(n => { if (!m.some(i => i.id === n.id)) m.push({ ...n }); });
    m = m.filter(i => !(i.id === 6 && i.name === 'Sausage')); /* Sausage removed from the menu */
    set('menu', m); set('menu_v2', 1); set('menu_v3', 1);
  }

  function seed() {
    if (get('seeded')) { upgradeMenu(); return; }
    set('menu', [
      { id: 1, name: 'Crispy Chicken',  category: 'Chicken', price: 60, available: true, image: 'chicken.png' },
      { id: 2, name: 'Crispy PorkChop', category: 'Pork',    price: 65, available: true, image: 'porkchop.png' },
      { id: 3, name: 'Juicy Hotdog',    category: 'Sides',   price: 40, available: true, image: 'hotdog.png' },
      { id: 4, name: 'Pork Meatballs',  category: 'Pork',    price: 35, available: true, image: 'meatballs.png' },
      { id: 5, name: 'Pork Embutido',   category: 'Pork',    price: 45, available: true, image: 'embutido.png' },
      { id: 7, name: 'Burger Steak',    category: 'Beef',    price: 55, available: true, image: 'burgersteak.png' },
      { id: 8, name: 'Bottled Water',   category: 'Drinks',  price: 15, available: true, image: 'water.png' }
    ]); set('menu_v2', 1); set('menu_v3', 1);
    set('admin', { name: 'Admin User', email: 'admin@crispyqueen.com', phone: '0917 123 1234', pw: DEF_PW });
    const menu = get('menu'), out = []; let n = 1, s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let d = 30; d >= 0; d--) {
      const count = d === 0 ? 3 : 8 + Math.floor(rnd() * 6);
      for (let i = 0; i < count; i++) {
        const items = [...Array(1 + Math.floor(rnd() * 3))].map(() => {
          const m = menu[Math.floor(rnd() * menu.length)];
          return { id: m.id, name: m.name, price: m.price, qty: 1 + Math.floor(rnd() * 2) };
        });
        const t = new Date(); t.setHours(8 + i, 10 + ((i * 7) % 50), 0, 0);
        const ts = d === 0 ? Math.round(t0() + (i + 1) * (Date.now() - t0()) / (count + 1)) : t.getTime() - d * DAY;
        const total = items.reduce((a, x) => a + x.price * x.qty, 0);
        out.push({ id: '#Order' + String(n++).padStart(3, '0'), ts, items, total, cash: total, disc: 0, voided: false });
      }
    }
    set('orders', out); set('cashier', DEF_CASHIER); set('seeded', 1);
  }

  /* ---------- auth ---------- */
  const session = () => get('session', null);
  function login(email, pw) {
    const a = get('admin');
    if (email.trim().toLowerCase() === a.email.toLowerCase() && pw === a.pw) { set('session', { role: 'admin', name: a.name, email: a.email }); return ''; }
    return 'Wrong email or password.';
  }
  const logout = () => { L.removeItem(P + 'session'); location.href = 'index.html'; };
  function guard(role) {
    const s = session();
    if (!s || (role && s.role !== role)) { location.replace('admin-login.html'); throw new Error('redirecting to login'); }
    return s;
  }

  /* ---------- cashier auth (session lasts until the tab is closed) ---------- */
  const csession = () => { try { return JSON.parse(sessionStorage.getItem(P + 'csession')); } catch { return null; } };
  function cashierLogin(user, pw) {
    upgradeCashier();
    const c = get('cashier');
    if (user.trim().toLowerCase() === c.username.toLowerCase() && pw === c.pw) { sessionStorage.setItem(P + 'csession', JSON.stringify({ role: 'cashier', name: c.name, username: c.username })); return ''; }
    return 'Wrong username or password.';
  }
  const cashierLogout = () => { sessionStorage.removeItem(P + 'csession'); location.href = 'cashier-login.html'; };
  function cashierGuard() {
    const s = csession();
    if (!s) { location.replace('cashier-login.html'); throw new Error('redirecting to cashier login'); }
    return s;
  }
  function setCashierPassword(cur, nw) {
    upgradeCashier();
    const c = get('cashier');
    if (cur !== c.pw) return false;
    set('cashier', { ...c, pw: nw }); return true;
  }
  function setCashierProfile(details) {
    upgradeCashier();
    set('cashier', { ...get('cashier'), ...details });
    const s = csession();
    if (s) sessionStorage.setItem(P + 'csession', JSON.stringify({ ...s, name: details.name }));
  }
  /* run fn when another tab/page changes orders or the menu (so open admin and cashier screens stay in sync) */
  function onChange(fn) {
    let t; addEventListener('storage', e => { if (e.key === null || e.key === P + 'orders' || e.key === P + 'menu') { clearTimeout(t); t = setTimeout(fn, 150); } });
  }

  /* ---------- reports ---------- */
  function report() {
    const o = live(), now = Date.now();
    const wk = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
    const mo = ts => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
    const grp = (list, key) => { const m = new Map(); list.forEach(x => { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return [...m].sort((a, b) => b[0] - a[0]); };
    const kpi = (label, l) => ({ salesLabel: label, salesValue: peso(sum(l)), ordersValue: String(l.length),
      highValue: peso(Math.max(0, ...l.map(x => x.total))), lowValue: peso(l.length ? Math.min(...l.map(x => x.total)) : 0) });
    const dailyRows = grp(o, x => new Date(x.ts).setHours(0, 0, 0, 0)).slice(0, 7).map(([k, l]) =>
      [new Date(k).toLocaleDateString('en-US') + (k === t0() ? ' (Today)' : ''), String(l.length), peso(Math.max(...l.map(x => x.total))), peso(sum(l))]);
    return {
      daily: { ...kpi("Today's Sales", o.filter(x => x.ts >= t0())), headers: ['Date', 'Orders', 'Highest Order', 'Total Sales'], rows: dailyRows },
      weekly: { ...kpi('Weekly Sales', o.filter(x => x.ts >= wk(now))), headers: ['Week', 'Period', 'Orders', 'Total Sales'],
        rows: grp(o, x => wk(x.ts)).slice(0, 4).map(([k, l]) => ['Week of ' + fd(k), fd(k) + ' – ' + fd(k + 6 * DAY), String(l.length), peso(sum(l))]) },
      monthly: { ...kpi('Monthly Sales', o.filter(x => x.ts >= mo(now))), headers: ['Month', 'Best Day', 'Orders', 'Total Sales'],
        rows: grp(o, x => mo(x.ts)).slice(0, 3).map(([k, l]) => {
          const best = grp(l, x => new Date(x.ts).setHours(0, 0, 0, 0)).sort((a, b) => sum(b[1]) - sum(a[1]))[0][0];
          return [new Date(k).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }), fd(best), String(l.length), peso(sum(l))];
        }) }
    };
  }

  /* ---------- UI helpers ---------- */
  function toast(msg, bad) {
    const t = document.createElement('div');
    t.className = 'fixed bottom-6 right-6 z-[60] px-4 py-3 rounded-md font-label text-label-lg shadow-lg ' + (bad ? 'bg-error text-on-error' : 'bg-inverse-surface text-inverse-on-surface');
    t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 3000);
  }
  const NAV = [['dashboard', 'admin-dashboard.html', 'Dashboard'], ['restaurant_menu', 'menu-management.html', 'Menu Management'],
    ['bar_chart', 'sales-report.html', 'Sales Report'], ['receipt_long', 'transactions.html', 'Transactions'],
    ['settings', 'account-settings.html', 'Account & Settings']];
  function sidebar() {
    const s = guard('admin'), here = location.pathname.split('/').pop() || '';
    const a = $('sidebar');
    a.className = 'w-full lg:w-64 shrink-0 lg:h-full lg:overflow-y-auto bg-surface-container-lowest border-b lg:border-b-0 lg:border-r border-outline-variant flex flex-col justify-between p-5';
    a.innerHTML = `<div class="flex flex-col gap-6">
      <div class="flex items-center gap-3 pb-4 border-b border-outline-variant"><img src="assets/logo.png" onerror="if(!this.dataset.t){this.dataset.t=1;this.src='logo.png'}else if(this.dataset.t==1){this.dataset.t=2;this.src='Logo.png'}" alt="Crispy Queen Logo" class="w-11 h-11 object-contain rounded-md">
        <div><p class="font-headline text-headline-md text-on-surface leading-none">Crispy Queen</p><p class="font-label text-label-sm text-primary uppercase mt-1">Admin Portal</p></div></div>
      <nav aria-label="Admin navigation" class="flex flex-col gap-1.5">${NAV.map(([ic, href, l]) => `<a href="${href}" ${href === here ? 'aria-current="page"' : ''} class="flex items-center gap-3 px-3.5 py-2.5 rounded-md font-label text-label-lg transition-colors duration-state-change ${href === here ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'}"><span class="material-symbols-outlined text-[20px]">${ic}</span><span>${l}</span></a>`).join('')}</nav></div>
      <div class="flex flex-col gap-3 pt-6 border-t border-outline-variant">
        <div class="flex items-center gap-3 px-2 py-1.5"><div class="w-9 h-9 rounded-full bg-surface-container-high text-primary flex items-center justify-center font-label text-label-md">${s.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}</div>
          <div class="min-w-0 flex-1"><p class="font-title text-body-md text-on-surface truncate">${s.name}</p><p class="font-body text-label-sm text-on-surface-variant truncate">${s.email}</p></div>
          </div><button id="logout-btn" type="button" class="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-md border border-outline-variant text-on-surface-variant font-label text-label-lg hover:bg-error-container hover:text-error transition-colors duration-state-change"><span class="material-symbols-outlined text-[20px]">logout</span><span>Log out</span></button></div>`;
    $('logout-btn').onclick = logout;
  }
  return { csession, cashierLogin, cashierLogout, cashierGuard, setCashierPassword, setCashierProfile, onChange, get, set, $, peso, sum, t0, when, periodOf, orders, live, nextId, addOrder, voidOrder, seed, session, login, logout, guard, report, toast, sidebar };
})();