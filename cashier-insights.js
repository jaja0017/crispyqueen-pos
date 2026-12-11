/*
 * Crispy Queen POS — Assistive Shift Insights (Cashier Dashboard)
 *
 * The cashier version of the admin AI panel. Same on-device engine (ai-insights.js), but the
 * content is what matters on the counter, not for the owner:
 *   - Shift pace vs. yesterday          - Rush-hour heads-up (how soon, how busy)
 *   - Next 2 hours outlook + favorites  - Out-of-stock alerts to tell customers
 *   - What to recommend right now       - Drink add-on goal and average-order tip
 *   - Items that haven't sold today     - Combos to offer, voids reminder
 *   - "Ask your shift assistant" box (English / Tagalog)
 *
 * Needs cq.js and ai-insights.js loaded first. Add <section id="cashier-insights"></section>.
 * Nothing leaves the device.
 */
const CQCashierInsights = (() => {
  const DAY = 864e5;
  const money = n => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sod = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const sum = a => a.reduce((s, o) => s + o.total, 0);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hourLabel = h => { const f = x => ((x + 11) % 12 + 1) + (x % 24 < 12 ? ' AM' : ' PM'); return f(h) + '–' + f(h + 1); };
  const signed = p => (p >= 0 ? '+' : '') + p.toFixed(1) + '%';
  const list = a => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

  /* ------------------------------------------------------------ build */
  function build(c) {
    const now = new Date(c.now), hr = now.getHours(), cards = [];
    const add = (key, tone, icon, title, text) => cards.push({ key, tone, icon, title, text });
    const menu = c.menu, avail = menu.filter(m => m.available !== false);
    const drinkNames = new Set(menu.filter(m => m.category === 'Drinks').map(m => m.name));
    const past = c.live.filter(o => o.ts >= c.today - 14 * DAY && o.ts < c.today);
    const nd = new Set(past.map(o => sod(o.ts))).size;
    const per = new Array(24).fill(0); past.forEach(o => per[new Date(o.ts).getHours()]++);
    for (let i = 0; i < 24; i++) per[i] = nd ? per[i] / nd : 0;
    const today = c.todayOrders, stToday = c.itemStats(today), stPast = c.itemStats(past);
    const x = { today, per, nd };

    /* shift pace */
    const tNow = sum(today), yBy = sum(c.yesterdayByNow);
    if (!today.length) add('pace', 'info', 'flag', 'Your shift is just starting', c.yesterdayAll.length ? `Yesterday ended at ${money(sum(c.yesterdayAll))} from ${c.yesterdayAll.length} orders. Orders you confirm will appear here.` : 'Orders you confirm will appear here.');
    else if (yBy > 0) { const p = (tNow - yBy) / yBy * 100; add('pace', p >= 0 ? 'good' : 'warn', p >= 0 ? 'trending_up' : 'trending_down', `You are ${p >= 0 ? 'ahead of' : 'behind'} yesterday's pace`, `${money(tNow)} from ${today.length} order${today.length === 1 ? '' : 's'} (${signed(p)} vs. yesterday at this time).${p < -15 ? ' Smile, suggest a drink or a side with each order.' : ''}`); }
    else add('pace', 'info', 'payments', 'Today so far', `${money(tNow)} from ${today.length} order${today.length === 1 ? '' : 's'}.`);

    /* rush hour heads-up */
    const total = per.reduce((a, b) => a + b, 0), act = per.filter(v => v > 0).length, avgH = total / (act || 1), pk = per.indexOf(Math.max(...per));
    x.rush = null;
    if (nd >= 3 && total) {
      if (per[pk] >= 1.4 * avgH) {
        const n = Math.max(1, Math.round(per[pk]));
        if (hr === pk) { x.rush = `Rush hour is now (${hourLabel(pk)}), usually about ${n} orders. Keep rice and fried items ready and keep the line moving.`; add('rush', 'warn', 'bolt', 'Rush hour is now', x.rush); }
        else if (hr < pk) { const mins = (pk - hr) * 60 - now.getMinutes(); x.rush = `Rush hour starts at ${hourLabel(pk).split('–')[0]} (in about ${mins} min), usually about ${n} orders. Prepare change, bags and receipt paper.`; add('rush', 'info', 'schedule', `Rush coming at ${hourLabel(pk)}`, x.rush); }
        else { x.rush = `The usual rush (${hourLabel(pk)}) has passed. Good time to restock and tidy the counter.`; add('rush', 'info', 'schedule', 'Rush hour has passed', x.rush); }
      } else { x.rush = `Traffic is fairly steady, about ${avgH.toFixed(1)} orders an hour on a typical day.`; add('rush', 'info', 'schedule', 'Steady traffic expected', x.rush); }
    }

    /* next 2 hours outlook */
    if (nd >= 3) {
      const exp = (per[hr + 1] || 0) + (per[hr + 2] || 0);
      const hrs = new Set([hr + 1, hr + 2]), q = new Map();
      past.filter(o => hrs.has(new Date(o.ts).getHours())).forEach(o => o.items.forEach(i => q.set(i.name, (q.get(i.name) || 0) + i.qty)));
      const fav = [...q].filter(([n]) => avail.some(m => m.name === n)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(a => a[0]);
      if (exp >= 1 && fav.length) { x.outlook = `About ${Math.round(exp)} orders expected in the next 2 hours. Likely favorites: ${list(fav)}.`; add('outlook', 'info', 'insights', 'Next 2 hours', x.outlook); }
    }

    /* stock alerts */
    const oos = menu.filter(m => m.available === false);
    x.oos = oos.map(m => m.name);
    if (oos.length) {
      const alt = [...c.stats14.values()].filter(r => avail.some(m => m.name === r.name)).sort((a, b) => b.qty - a.qty)[0];
      add('oos', 'warn', 'inventory_2', `${oos.length} item${oos.length === 1 ? '' : 's'} unavailable`, `Tell customers: ${list(oos.map(m => m.name))} ${oos.length === 1 ? 'is' : 'are'} out.${alt ? ` Offer ${alt.name} instead, it is a favorite.` : ''}`);
    } else add('oos', 'good', 'check_circle', 'Everything is available', 'No item is marked out of stock. Update Menu Management if something runs out.');

    /* what to recommend */
    let rec = [...stToday.values()].sort((a, b) => b.qty - a.qty), recLabel = 'today';
    if (rec.length < 3) { rec = [...c.stats7.values()].sort((a, b) => b.qty - a.qty); recLabel = 'this week'; }
    x.rec = rec.filter(r => avail.some(m => m.name === r.name)).slice(0, 3).map(r => avail.find(m => m.name === r.name));
    if (x.rec.length) add('rec', 'good', 'thumb_up', 'Recommend these when unsure', `Top sellers ${recLabel}: ${list(x.rec.map(m => `${m.name} (${money(m.price)})`))}.`);

    /* drink add-on goal */
    if (drinkNames.size && avail.some(m => drinkNames.has(m.name))) {
      const rate = l => (l.length ? l.filter(o => o.items.some(i => drinkNames.has(i.name))).length / l.length : null);
      const rt = rate(today), rp = rate(past), dn = avail.find(m => drinkNames.has(m.name));
      x.drink = { rt, rp, n: today.filter(o => o.items.some(i => drinkNames.has(i.name))).length };
      if (rt !== null && today.length >= 3) add('drink', rp !== null && rt < rp ? 'warn' : 'good', 'local_drink', `Drink add-ons: ${x.drink.n} of ${today.length} orders (${Math.round(rt * 100)}%)`, `${rp !== null ? `Usual is ${Math.round(rp * 100)}%. ` : ''}Ask “Add a ${dn.name.toLowerCase()}?” on every meal order.`);
      else if (rp !== null) add('drink', 'info', 'local_drink', 'Upsell tip: ask for a drink', `About ${Math.round(rp * 100)}% of orders usually include a drink. Try “Add a ${dn.name.toLowerCase()}?” with each meal.`);
    }

    /* average order */
    if (today.length >= 3 && past.length >= 10) {
      const at = tNow / today.length, ap = sum(past) / past.length;
      add('avg', at < ap * 0.9 ? 'warn' : 'good', 'receipt_long', `Average order ${money(at)}`, at < ap * 0.9 ? `Usual is ${money(ap)}. Suggest a side or a drink to lift the order.` : `Usual is ${money(ap)}. Nice, you are at or above the normal ticket.`);
    }

    /* not sold yet today */
    if (today.length >= 4 && nd >= 3) {
      const miss = avail.map(m => ({ m, d: ((stPast.get(m.name) || { qty: 0 }).qty) / nd })).filter(r => r.d >= 2 && !stToday.has(r.m.name)).sort((a, b) => b.d - a.d)[0];
      if (miss) add('miss', 'info', 'campaign', `${miss.m.name} hasn't sold yet today`, `It usually sells about ${Math.round(miss.d)} a day. Mention it to customers.`);
    }

    /* combo to offer */
    const pairs = new Map();
    c.last14.forEach(o => { const n = [...new Set(o.items.map(i => i.name))].sort(); for (let a = 0; a < n.length; a++) for (let b = a + 1; b < n.length; b++) { const k = n[a] + ' + ' + n[b]; pairs.set(k, (pairs.get(k) || 0) + 1); } });
    const top = [...pairs].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 4) add('combo', 'info', 'link', `Offer a combo: ${top[0]}`, `Customers often order these together (${top[1]} times in 14 days). Suggest the pair.`);

    /* voids */
    const vt = c.voids ? CQ.orders().filter(o => o.voided && o.ts >= c.today).length : 0;
    x.voids = vt;
    add('voids', vt ? 'warn' : 'good', vt ? 'block' : 'verified', vt ? `${vt} voided order${vt === 1 ? '' : 's'} today` : 'No voided orders today', vt ? 'Read the order back to the customer before confirming payment to avoid mistakes.' : 'Reading the order back before payment keeps it that way.');

    const head = [today.length ? `${money(tNow)} from ${today.length} order${today.length === 1 ? '' : 's'} so far.` : 'Shift just started.'];
    if (x.rush) head.push(x.rush);
    if (oos.length) head.push(`Out of stock: ${list(oos.map(m => m.name))}.`);
    return { ...c, cards, headline: head.join(' '), x };
  }

  /* ------------------------------------------------------------ Q&A */
  function answer(question, r) {
    const q = question.toLowerCase().trim(), has = re => re.test(q), x = r.x;
    const L = (text, lines) => ({ text, lines });
    const card = k => r.cards.find(c => c.key === k);
    if (!q) return L('Ask about your shift, rush hour, what to recommend or what is out of stock.');
    if (has(/\b(help|what can you|ano ang kaya)\b/)) return L('Try asking:', ['“How am I doing today?”', '“When is the next rush?”', '“What should I recommend?”', '“What is out of stock?”', '“How many drinks did we sell?”', '“Show my last 5 orders”', '“Best seller today?”']);
    if (has(/\b(how am i|kumusta|shift|status|summary|overview|brief|doing)\b/)) return L(r.headline);
    if (has(/\b(rush|busy|peak|dagsa|siksikan|next hour|susunod)\b/)) return L(x.rush || 'Not enough history yet to predict the rush.');
    if (has(/\b(next 2|two hours|outlook|expect|inaasahan)\b/)) return L(x.outlook || 'Not enough history yet for an outlook.');
    if (has(/\b(out of stock|unavailable|ubos|naubos|wala)\b/)) return L(x.oos.length ? 'Unavailable now:' : 'Everything is available.', x.oos.length ? x.oos : null);
    if (has(/\b(recommend|suggest|push|offer|ano ang masarap|irekomenda|upsell)\b/)) return x.rec.length ? L('Recommend these:', x.rec.map(m => `${m.name}: ${money(m.price)}`)) : L('Not enough sales yet to recommend.');
    if (has(/\b(drink|drinks|inumin|tubig|water)\b/) && has(/\b(sold|sell|how many|ilan|rate|add)\b/)) {
      const n = r.todayOrders.reduce((s, o) => s + o.items.filter(i => r.menu.some(m => m.name === i.name && m.category === 'Drinks')).reduce((a, i) => a + i.qty, 0), 0);
      return L(`${n} drink${n === 1 ? '' : 's'} sold today${x.drink && x.drink.rt !== null ? `, in ${x.drink.n} of ${r.todayOrders.length} orders (${Math.round(x.drink.rt * 100)}%)` : ''}.`);
    }
    if (has(/\b(last|recent|latest|huling)\b/) && has(/\b(order|orders|transaction|benta)\b/)) {
      const rows = r.todayOrders.slice(-5).reverse();
      return rows.length ? L('Your latest orders:', rows.map(o => `${o.id} · ${new Date(o.ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} · ${o.items.map(i => i.qty + '× ' + i.name).join(', ')} · ${money(o.total)}`)) : L('No orders yet today.');
    }
    if (has(/\b(void|voided|cancel)\b/)) return L(x.voids ? `${x.voids} voided order${x.voids === 1 ? '' : 's'} today.` : 'No voided orders today.');
    if (has(/\b(combo|pair|together|sabay)\b/)) return card('combo') ? L(card('combo').title + '. ' + card('combo').text) : L('No clear combo yet.');
    /* sales-type questions (best seller, totals, average, yesterday ...) use the shared engine */
    if (typeof CQInsights !== 'undefined') { const a = CQInsights.answer(question, r); if (a && !/not sure I understood/.test(a.text)) return a; }
    return L('I’m not sure about that. Try “how am I doing?”, “when is the next rush?” or “what should I recommend?”. Type “help” for more.');
  }

  /* ------------------------------------------------------------ UI */
  const CSS = `
  .ci{background:#fff;border:1px solid var(--border,#f1d9d5);border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:14px;color:var(--text,#2b1a1a);margin:0 0 18px}
  .ci-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:10px}
  .ci-title{margin:0;display:flex;align-items:center;gap:8px;font-family:var(--serif,Lora,Georgia,serif);font-size:19px;font-weight:600}
  .ci-tag{font-family:var(--sans,Inter,sans-serif);font-size:10px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--maroon,#9b0f1a);background:var(--pink,#fde9e5);border-radius:20px;padding:4px 8px}
  .ci-sub{margin:3px 0 0;font-size:12px;color:var(--muted,#7a6a6a)}
  .ci-btn{border:1px solid var(--border,#f1d9d5);background:#fff;color:var(--maroon,#9b0f1a);border-radius:8px;padding:8px 12px;font-weight:600;font-size:12px;cursor:pointer}
  .ci-btn:hover{background:var(--pink,#fde9e5)}
  .ci-brief{margin:0;background:var(--pink,#fde9e5);border-left:4px solid var(--maroon,#9b0f1a);border-radius:8px;padding:11px 14px;font-size:14px;line-height:1.55;font-weight:500}
  .ci-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(235px,1fr));gap:10px}
  .ci-card{border:1px solid var(--border,#f1d9d5);border-left-width:4px;border-radius:10px;padding:11px 13px;background:#fff}
  .ci-card.good{border-left-color:var(--green,#1f8a4c)}.ci-card.warn{border-left-color:var(--yellow,#f4b52a)}.ci-card.info{border-left-color:#3b6fb6}
  .ci-card h3{margin:0 0 4px;font-size:13px;line-height:1.3}
  .ci-card p{margin:0;font-size:12.5px;line-height:1.5;color:var(--muted,#7a6a6a)}
  .ci-ask{border:1px solid var(--border,#f1d9d5);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:9px}
  .ci-ask h3{margin:0;font-size:14px}
  .ci-chat{display:flex;flex-direction:column;gap:7px;max-height:220px;overflow-y:auto}
  .ci-msg{font-size:12.5px;line-height:1.5;border-radius:9px;padding:7px 10px;max-width:92%;word-break:break-word}
  .ci-msg.u{align-self:flex-end;background:var(--maroon,#9b0f1a);color:#fff}.ci-msg.a{align-self:flex-start;background:var(--pink,#fde9e5)}
  .ci-msg ul{margin:5px 0 0 16px;padding:0}
  .ci-chips{display:flex;flex-wrap:wrap;gap:6px}
  .ci-chip{border:1px solid var(--border,#f1d9d5);background:#fff;color:var(--muted,#7a6a6a);border-radius:20px;padding:6px 10px;font-size:11.5px;font-weight:600;cursor:pointer}
  .ci-chip:hover{border-color:var(--maroon,#9b0f1a);color:var(--maroon,#9b0f1a)}
  .ci-form{display:flex;gap:6px}
  .ci-form input{flex:1;min-width:0;border:1px solid var(--border,#f1d9d5);border-radius:8px;padding:9px 11px;font-size:13px;background:#fff}
  .ci-form button{border:0;background:var(--maroon,#9b0f1a);color:#fff;border-radius:8px;padding:0 14px;font-weight:600;font-size:13px;cursor:pointer}
  .ci-foot{margin:0;font-size:11.5px;color:var(--muted,#7a6a6a)}
  `;
  const CHIPS = ['How am I doing today?', 'When is the next rush?', 'What should I recommend?', 'What is out of stock?', 'How many drinks did we sell?', 'Show my last 5 orders'];
  const ICON = { good: '✓', warn: '!', info: 'i' };

  function mount(id = 'cashier-insights') {
    const root = document.getElementById(id);
    if (!root || typeof CQInsights === 'undefined') return;
    if (!document.getElementById('ci-style')) { const s = document.createElement('style'); s.id = 'ci-style'; s.textContent = CSS; document.head.appendChild(s); }
    const compute = () => build(CQInsights.analyze(CQ.orders(), CQ.get('menu', [])));
    let chatHTML = '';
    const draw = () => {
      let r; try { r = compute(); } catch (e) { console.error(e); root.innerHTML = ''; return; }
      root.innerHTML = `<div class="ci">
        <div class="ci-head"><div><h2 class="ci-title">Shift Assistant <span class="ci-tag">Assistive AI</span></h2><p class="ci-sub">Live tips for your counter, based on this shop's own sales. Runs on this device.</p></div><button type="button" class="ci-btn" data-ci="refresh">Refresh</button></div>
        <p class="ci-brief">${esc(r.headline)}</p>
        <div class="ci-grid">${r.cards.map(c => `<article class="ci-card ${c.tone}"><h3>${ICON[c.tone]} ${esc(c.title)}</h3><p>${esc(c.text)}</p></article>`).join('')}</div>
        <section class="ci-ask" aria-label="Ask the shift assistant"><h3>Ask your shift assistant</h3>
          <div class="ci-chat" id="ci-chat" aria-live="polite">${chatHTML || '<div class="ci-msg a">Hi! Ask about your shift, the next rush, what to recommend or what is out of stock. English or Tagalog.</div>'}</div>
          <div class="ci-chips">${CHIPS.map(t => `<button type="button" class="ci-chip" data-ci="chip">${esc(t)}</button>`).join('')}</div>
          <form class="ci-form" id="ci-form" autocomplete="off"><input id="ci-input" type="text" placeholder="e.g. Kailan ang susunod na rush?" aria-label="Ask a question"><button type="submit">Ask</button></form></section>
        <p class="ci-foot">Suggestions come from recorded orders. Always follow shop policy and the owner's instructions.</p></div>`;
      const chat = root.querySelector('#ci-chat'), input = root.querySelector('#ci-input');
      const say = (who, html) => { const d = document.createElement('div'); d.className = 'ci-msg ' + who; d.innerHTML = html; chat.appendChild(d); chat.scrollTop = chat.scrollHeight; chatHTML = chat.innerHTML; };
      const ask = t => { if (!t.trim()) return; say('u', esc(t)); const a = answer(t, compute()); say('a', esc(a.text) + (a.lines ? '<ul>' + a.lines.map(l => `<li>${esc(l)}</li>`).join('') + '</ul>' : '')); };
      root.querySelector('#ci-form').onsubmit = e => { e.preventDefault(); ask(input.value); input.value = ''; };
      root.querySelectorAll('[data-ci=chip]').forEach(b => b.onclick = () => ask(b.textContent));
      root.querySelector('[data-ci=refresh]').onclick = draw;
    };
    draw();
    /* keep the cards fresh (rush countdown, new orders) without wiping what was typed */
    setInterval(() => { const i = root.querySelector('#ci-input'); if (!i || !i.value) draw(); }, 60000);
    if (typeof CQ.onChange === 'function') CQ.onChange(() => { const i = root.querySelector('#ci-input'); if (!i || !i.value) draw(); });
  }

  return { build, answer, mount };
})();

if (typeof document !== 'undefined' && typeof CQ !== 'undefined') CQCashierInsights.mount('cashier-insights');
if (typeof module !== 'undefined') module.exports = CQCashierInsights;
