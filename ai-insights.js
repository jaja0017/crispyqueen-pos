/*
 * Crispy Queen POS — Assistive Sales Insights (Admin)
 *
 * An on-device analytics assistant. It reads the same orders + menu the POS already stores
 * (cq.js -> localStorage), writes plain-language insights, forecasts tomorrow's demand and
 * answers typed questions ("What sold best this week?", "Ano ang pinakamabenta?").
 *
 * - No data leaves the browser and no API key is needed.
 * - The engine is pure (CQInsights.analyze / CQInsights.answer), so it can later be swapped for
 *   an LLM call on a backend without touching the UI.
 *
 * Load after cq.js. Add <section id="ai-insights"></section> where the panel should appear.
 */
const CQInsights = (() => {
  const DAY = 864e5;
  const PESO = n => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const PESO0 = n => '₱' + Math.round(Number(n || 0)).toLocaleString('en-PH');
  const sod = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const sum = a => a.reduce((s, o) => s + o.total, 0);
  const pct = (a, b) => (b ? ((a - b) / b) * 100 : null);
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const hourLabel = h => { const f = x => ((x + 11) % 12 + 1) + (x % 24 < 12 ? ' AM' : ' PM'); return f(h) + '–' + f(h + 1); };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const signed = p => (p >= 0 ? '+' : '') + p.toFixed(1) + '%';

  /* ------------------------------------------------------------------ analysis */
  function analyze(orders, menu, now = Date.now()) {
    const live = orders.filter(o => !o.voided);
    const today = sod(now);
    const inRange = (a, b, list = live) => list.filter(o => o.ts >= a && o.ts < b);
    const catOf = new Map();
    menu.forEach(m => { catOf.set(String(m.id), m.category); catOf.set(m.name, m.category); });

    const itemStats = list => {
      const m = new Map();
      list.forEach(o => o.items.forEach(i => {
        const r = m.get(i.name) || { name: i.name, qty: 0, rev: 0, orders: 0 };
        r.qty += i.qty; r.rev += i.qty * i.price; r.orders += 1; m.set(i.name, r);
      }));
      return m;
    };

    const ctx = {
      now, today, live, menu,
      todayOrders: inRange(today, now + 1),
      yesterdayAll: inRange(today - DAY, today),
      yesterdayByNow: inRange(today - DAY, now - DAY + 1),
      last7: inRange(today - 6 * DAY, now + 1),
      prev7: inRange(today - 13 * DAY, now - 7 * DAY + 1), /* same length as last7, so a part-day today is compared fairly */
      last14: inRange(today - 13 * DAY, now + 1),
      last28: inRange(today - 27 * DAY, now + 1),
      voids: orders.filter(o => o.voided && o.ts >= today - 13 * DAY).length,
      allLast14: orders.filter(o => o.ts >= today - 13 * DAY).length,
      catOf, itemStats
    };
    ctx.stats7 = itemStats(ctx.last7);
    ctx.statsPrev7 = itemStats(ctx.prev7);
    ctx.stats14 = itemStats(ctx.last14);
    ctx.stats28 = itemStats(ctx.last28);
    ctx.forecast = forecast(ctx);
    ctx.insights = buildInsights(ctx);
    ctx.headline = headline(ctx);
    return ctx;
  }

  /* expected sales / item quantities for tomorrow, from the same weekday in the last 5 weeks */
  function forecast(c) {
    const target = new Date(c.today + DAY * 1.5); /* a time safely inside tomorrow, DST-proof */
    const wd = target.getDay();
    const days = [];
    for (let k = 1; k <= 5; k++) {
      const start = sod(c.today + DAY * 1.5 - 7 * k * DAY);
      const list = c.live.filter(o => o.ts >= start && o.ts < start + DAY * 1.02 && sod(o.ts) === start);
      if (list.length) days.push(list);
    }
    let basis = days, label = 'the last ' + days.length + ' ' + WEEKDAYS[wd] + (days.length > 1 ? 's' : '');
    if (!days.length) { /* not enough weekday history: fall back to the average day of the last 7 days */
      const by = new Map(); c.last7.filter(o => o.ts < c.today).forEach(o => { const k = sod(o.ts); (by.get(k) || by.set(k, []).get(k)).push(o); });
      basis = [...by.values()]; label = 'your recent daily average';
    }
    if (!basis.length) return null;
    const avgSales = basis.reduce((s, l) => s + sum(l), 0) / basis.length;
    const avgOrders = basis.reduce((s, l) => s + l.length, 0) / basis.length;
    const qty = new Map();
    basis.forEach(l => l.forEach(o => o.items.forEach(i => qty.set(i.name, (qty.get(i.name) || 0) + i.qty))));
    const availableNames = new Set(c.menu.filter(m => m.available !== false).map(m => m.name));
    const prep = [...qty].filter(([n]) => availableNames.has(n))
      .map(([name, q]) => ({ name, expected: q / basis.length, prep: Math.ceil((q / basis.length) * 1.1) }))
      .sort((a, b) => b.expected - a.expected);
    return { weekday: WEEKDAYS[wd], label, days: basis.length, sales: avgSales, orders: avgOrders, prep };
  }

  function buildInsights(c) {
    const out = [];
    const add = (tone, icon, title, text) => out.push({ tone, icon, title, text });

    /* 1 — today's pace vs yesterday at the same time */
    const tNow = sum(c.todayOrders), yBy = sum(c.yesterdayByNow);
    if (!c.todayOrders.length) {
      add('info', 'schedule', 'No sales yet today', c.yesterdayAll.length ? `Yesterday closed at ${PESO(sum(c.yesterdayAll))} from ${c.yesterdayAll.length} orders.` : 'Orders will show up here as soon as the cashier confirms a payment.');
    } else if (yBy > 0) {
      const p = pct(tNow, yBy);
      add(p >= 0 ? 'good' : 'warn', p >= 0 ? 'trending_up' : 'trending_down', `Today is ${p >= 0 ? 'ahead of' : 'behind'} yesterday`,
        `${PESO(tNow)} so far (${signed(p)} vs. yesterday at this time, ${PESO(yBy)}).`);
    } else {
      add('info', 'payments', 'Today so far', `${PESO(tNow)} from ${c.todayOrders.length} order${c.todayOrders.length === 1 ? '' : 's'}.`);
    }

    /* 2 — week over week */
    const w = sum(c.last7), pw = sum(c.prev7), wp = pct(w, pw);
    if (wp !== null) add(wp >= 0 ? 'good' : 'warn', wp >= 0 ? 'show_chart' : 'south_east', `Last 7 days: ${signed(wp)} week-over-week`,
      `${PESO(w)} from ${c.last7.length} orders, compared with ${PESO(pw)} the 7 days before.${wp < -10 ? ' A drop this size is worth a look: check stock-outs and opening hours.' : ''}`);

    /* 3 — best seller */
    const s7 = [...c.stats7.values()];
    if (s7.length) {
      const byQty = [...s7].sort((a, b) => b.qty - a.qty)[0], byRev = [...s7].sort((a, b) => b.rev - a.rev)[0];
      const share = byRev.rev / (w || 1) * 100;
      add('good', 'workspace_premium', `Best seller: ${byQty.name}`,
        `${byQty.qty} sold in 7 days.` + (byRev.name !== byQty.name ? ` ${byRev.name} earns the most revenue (${PESO(byRev.rev)}).` : ` It brings in ${PESO(byRev.rev)} (${share.toFixed(0)}% of sales).`));
    }

    /* 4 — rising / falling item */
    const moves = s7.map(i => ({ i, prev: (c.statsPrev7.get(i.name) || { qty: 0 }).qty }))
      .filter(x => Math.max(x.i.qty, x.prev) >= 6 && x.prev > 0)
      .map(x => ({ name: x.i.name, now: x.i.qty, prev: x.prev, p: pct(x.i.qty, x.prev) }));
    if (moves.length) {
      const up = [...moves].sort((a, b) => b.p - a.p)[0], down = [...moves].sort((a, b) => a.p - b.p)[0];
      if (up.p >= 15) add('good', 'north_east', `${up.name} is gaining momentum`, `${up.now} sold this week vs. ${up.prev} last week (${signed(up.p)}). Make sure it never runs out.`);
      if (down.p <= -15 && down.name !== up.name) add('warn', 'south_east', `${down.name} is cooling off`, `${down.now} sold this week vs. ${down.prev} last week (${signed(down.p)}). Try pairing it in a combo or checking its availability.`);
    }

    /* 5 — slow mover (counts menu items with no sales) */
    const avail = c.menu.filter(m => m.available !== false);
    if (avail.length > 2 && c.last14.length >= 10) {
      const ranked = avail.map(m => ({ name: m.name, qty: (c.stats14.get(m.name) || { qty: 0 }).qty })).sort((a, b) => a.qty - b.qty);
      const slow = ranked[0], total14 = ranked.reduce((s, r) => s + r.qty, 0);
      if (slow.qty / (total14 || 1) < 0.08) add('warn', 'hourglass_bottom', `Slow mover: ${slow.name}`,
        slow.qty ? `Only ${slow.qty} sold in 14 days. Consider a combo, a promo price or a smaller prep batch.` : 'No sales in 14 days. Consider a promo, a photo refresh, or removing it from the menu.');
    }

    /* 6 — peak hour */
    const hrs = new Array(24).fill(0);
    c.last14.forEach(o => hrs[new Date(o.ts).getHours()]++);
    const ph = hrs.indexOf(Math.max(...hrs));
    const activeHrs = hrs.filter(n => n > 0).length, avgHr = c.last14.length / (activeHrs || 1);
    if (c.last14.length >= 10 && hrs[ph] >= 1.5 * avgHr) {
      const share = hrs[ph] / c.last14.length * 100;
      add('info', 'schedule', `Rush hour: ${hourLabel(ph)}`, `${share.toFixed(0)}% of orders arrive in this hour. Have rice and fried items ready 20–30 minutes earlier and put your fastest cashier on.`);
    }

    /* 7 — best weekday */
    const wd = new Array(7).fill(0), wdDays = Array.from({ length: 7 }, () => new Set());
    c.last28.forEach(o => { const d = new Date(o.ts).getDay(); wd[d] += o.total; wdDays[d].add(sod(o.ts)); });
    const avgWd = wd.map((t, i) => (wdDays[i].size ? t / wdDays[i].size : 0));
    if (c.last28.length >= 20) {
      const best = avgWd.indexOf(Math.max(...avgWd)), worst = avgWd.indexOf(Math.min(...avgWd.filter(x => x > 0)));
      add('info', 'calendar_month', `${WEEKDAYS[best]} is your strongest day`, `It averages ${PESO0(avgWd[best])} per day; ${WEEKDAYS[worst]} is the quietest at ${PESO0(avgWd[worst])}.`);
    }

    /* 8 — average order value + drink attach rate */
    if (c.last14.length >= 10) {
      const aov = sum(c.last14) / c.last14.length;
      const withDrink = c.last14.filter(o => o.items.some(i => c.catOf.get(i.name) === 'Drinks')).length / c.last14.length * 100;
      const hasDrinks = c.menu.some(m => m.category === 'Drinks' && m.available !== false);
      if (hasDrinks && withDrink < 40) add('warn', 'local_drink', `Only ${withDrink.toFixed(0)}% of orders include a drink`,
        `Average order is ${PESO(aov)}. Offering "meal + drink" at the counter could lift this. A 1-in-5 conversion would add roughly ${PESO0(c.last14.length / 14 * 0.2 * (c.menu.find(m => m.category === 'Drinks') || { price: 15 }).price)} per day.`);
      else add('info', 'receipt_long', `Average order: ${PESO(aov)}`, hasDrinks ? `${withDrink.toFixed(0)}% of orders include a drink.` : 'Based on the last 14 days.');
    }

    /* 9 — frequent pair */
    if (c.last28.length >= 20) {
      const pairs = new Map();
      c.last28.forEach(o => { const n = [...new Set(o.items.map(i => i.name))].sort(); for (let a = 0; a < n.length; a++) for (let b = a + 1; b < n.length; b++) { const k = n[a] + ' + ' + n[b]; pairs.set(k, (pairs.get(k) || 0) + 1); } });
      const top = [...pairs].sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] >= 4) add('info', 'link', `Popular combo: ${top[0]}`, `Ordered together ${top[1]} times in 28 days. A combo price could turn this habit into a bigger basket.`);
    }

    /* 10 — voids */
    if (c.allLast14 >= 10) {
      const vr = c.voids / c.allLast14 * 100;
      if (vr >= 5) add('warn', 'block', `High void rate: ${vr.toFixed(1)}%`, `${c.voids} of ${c.allLast14} orders were voided in 14 days. Review Transactions for repeated mistakes or training gaps.`);
    }

    /* 11 — popular but out of stock */
    const oos = c.menu.filter(m => m.available === false).map(m => ({ m, q: (c.stats14.get(m.name) || { qty: 0 }).qty })).filter(x => x.q >= 8).sort((a, b) => b.q - a.q)[0];
    if (oos) add('warn', 'inventory_2', `${oos.m.name} is marked out of stock`, `It sold ${oos.q} in the last 14 days. Restock soon, because each day unavailable is lost sales.`);

    return out;
  }

  function headline(c) {
    const t = sum(c.todayOrders), y = sum(c.yesterdayByNow), p = pct(t, y), wp = pct(sum(c.last7), sum(c.prev7));
    const best = [...c.stats7.values()].sort((a, b) => b.rev - a.rev)[0];
    const parts = [];
    if (c.todayOrders.length) parts.push(`Today you have ${PESO(t)} from ${c.todayOrders.length} order${c.todayOrders.length === 1 ? '' : 's'}${p !== null ? `, ${p >= 0 ? 'ahead of' : 'behind'} yesterday's pace (${signed(p)})` : ''}.`);
    else parts.push('No sales recorded yet today.');
    if (wp !== null) parts.push(`The past 7 days are ${wp >= 0 ? 'up' : 'down'} ${Math.abs(wp).toFixed(1)}% on the week before.`);
    if (best) parts.push(`${best.name} is your top earner this week.`);
    if (c.forecast) parts.push(`Expect about ${PESO0(c.forecast.sales)} tomorrow (${c.forecast.weekday}).`);
    return parts.join(' ');
  }

  /* ------------------------------------------------------------------ Q&A */
  const NUMW = {};
  function periodOf(q, c) {
    const T = c.today;
    if (/\b(kahapon|yesterday)\b/.test(q)) return { a: T - DAY, b: T, name: 'yesterday' };
    if (/\b(last|nakaraang|nakaraan)\s+(week|linggo)\b/.test(q)) return { a: T - 13 * DAY, b: c.now - 7 * DAY + 1, name: 'the 7 days before' };
    if (/\b(month|buwan|30 days)\b/.test(q)) return { a: T - 29 * DAY, b: c.now + 1, name: 'the last 30 days' };
    if (/\b(week|linggo|7 days)\b/.test(q)) return { a: T - 6 * DAY, b: c.now + 1, name: 'the last 7 days' };
    if (/\b(today|ngayon|ngayong araw)\b/.test(q)) return { a: T, b: c.now + 1, name: 'today' };
    return null;
  }
  function matchItems(q, menu) {
    const toks = q.split(/[^a-z0-9]+/).filter(t => t.length > 2);
    const alias = { manok: 'chicken', baboy: 'pork', tubig: 'water', bola: 'meatballs', steak: 'steak', burger: 'burger' };
    const t2 = toks.map(t => alias[t] || t);
    let best = 0; const hits = [];
    menu.forEach(m => {
      const nt = m.name.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 2);
      const score = nt.filter(n => t2.some(t => t === n || (t.length > 3 && (n.startsWith(t) || t.startsWith(n))))).length;
      if (score > 0) { hits.push({ m, score }); best = Math.max(best, score); }
    });
    return hits.filter(h => h.score === best).map(h => h.m);
  }
  const listLines = (rows, f) => rows.map((r, i) => `${i + 1}. ${f(r)}`);

  function answer(question, c) {
    const q = question.toLowerCase().trim();
    if (!q) return { text: 'Ask me about sales, best sellers, rush hours or tomorrow’s forecast.' };
    const per = periodOf(q, c);
    const range = per || { a: c.today - 6 * DAY, b: c.now + 1, name: 'the last 7 days' };
    const list = c.live.filter(o => o.ts >= range.a && o.ts < range.b);
    const stats = c.itemStats(list);
    const sorted = [...stats.values()];
    const has = re => re.test(q);

    if (has(/\b(help|what can you|ano ang kaya)\b/)) return { text: 'I can answer things like:', lines: ['“What sold best this week?”', '“How much did we make yesterday?”', '“How many porkchops did we sell this month?”', '“When is our rush hour?”', '“What should I prepare for tomorrow?”', '“Which item sells the slowest?”', '“Give me advice to increase sales.”'] };

    if (has(/\b(tomorrow|bukas|forecast|predict|expect|prep|prepare|ihanda|handa)\b/)) {
      const f = c.forecast;
      if (!f) return { text: 'I need at least a few days of sales history before I can forecast.' };
      return { text: `Based on ${f.label}, expect about ${PESO0(f.sales)} from roughly ${Math.round(f.orders)} orders on ${f.weekday}. Suggested prep (includes a 10% buffer):`,
        lines: f.prep.slice(0, 7).map(p => `${p.name}: ${p.prep} (avg. ${p.expected.toFixed(1)})`) };
    }

    if (has(/\b(peak|busy|rush|hour|oras|time|pinakamarami)\b/) && !has(/\b(best|top)\b/)) {
      const hrs = new Array(24).fill(0); c.last14.forEach(o => hrs[new Date(o.ts).getHours()]++);
      const top = hrs.map((n, h) => ({ h, n })).sort((a, b) => b.n - a.n).slice(0, 3).filter(x => x.n);
      if (!top.length) return { text: 'Not enough orders yet to find your rush hours.' };
      return { text: `Your busiest hours over the last 14 days (${c.last14.length} orders):`, lines: top.map(x => `${hourLabel(x.h)}: ${x.n} orders`) };
    }

    if (has(/\b(void|voided|cancel|cancelled)\b/)) return { text: `${c.voids} of ${c.allLast14} orders were voided in the last 14 days (${c.allLast14 ? (c.voids / c.allLast14 * 100).toFixed(1) : 0}%).` };

    if (has(/\b(advice|tips?|improve|increase|grow|boost|recommend|suggest|ideas?|payo|pagbutihin)\b/)) {
      const acts = c.insights.filter(i => i.tone === 'warn').concat(c.insights.filter(i => i.tone !== 'warn' && /combo|drink|Rush/.test(i.title + i.text))).slice(0, 4);
      return { text: acts.length ? 'Here is what I would act on first:' : 'Things look healthy. Keep an eye on your best sellers and stock levels.', lines: acts.map(i => `${i.title}: ${i.text}`) };
    }

    if (has(/\b(vs|versus|compare|compared|kumpara)\b/)) {
      const a = sum(c.last7), b = sum(c.prev7), p = pct(a, b);
      return { text: `The last 7 days: ${PESO(a)} (${c.last7.length} orders). The 7 days before: ${PESO(b)} (${c.prev7.length} orders).${p !== null ? ' Change: ' + signed(p) + '.' : ''}` };
    }

    const items = matchItems(q, c.menu);
    if (items.length && !has(/\b(best|top|worst|slow\w*)\b/)) {
      return { text: `Sales of ${items.map(i => i.name).join(' / ')} for ${range.name}:`,
        lines: items.map(i => { const s = stats.get(i.name) || { qty: 0, rev: 0 }; return `${i.name}: ${s.qty} sold, ${PESO(s.rev)}`; }) };
    }

    if (has(/\b(best|top|popular|bestsell|pinakamabenta|mabenta|most|madalas)\b/)) {
      if (!sorted.length) return { text: `There are no sales for ${range.name}.` };
      const rows = sorted.sort((a, b) => b.qty - a.qty).slice(0, 5);
      return { text: `Top sellers for ${range.name}:`, lines: listLines(rows, r => `${r.name}: ${r.qty} sold, ${PESO(r.rev)}`) };
    }
    if (has(/\b(worst|slow\w*|least|lowest|kaunti|pinakamabagal|hindi mabenta)\b/)) {
      const names = c.menu.map(m => ({ name: m.name, qty: (stats.get(m.name) || { qty: 0 }).qty, rev: (stats.get(m.name) || { rev: 0 }).rev })).sort((a, b) => a.qty - b.qty).slice(0, 3);
      return { text: `Slowest items for ${range.name}:`, lines: listLines(names, r => `${r.name}: ${r.qty} sold, ${PESO(r.rev)}`) };
    }
    if (has(/\b(average|avg|aov|basket)\b/)) {
      const aov = list.length ? sum(list) / list.length : 0;
      return { text: `Average order for ${range.name} is ${PESO(aov)} across ${list.length} orders.` };
    }
    if (has(/\b(orders?|transactions?|customers?|ilan)\b/)) return { text: `${list.length} order${list.length === 1 ? '' : 's'} for ${range.name}.` };
    if (has(/\b(sales?|revenue|income|earn|made|kita|benta|total|gross|how much|magkano)\b/)) {
      const t = sum(list);
      return { text: `${PESO(t)} for ${range.name} from ${list.length} orders${list.length ? ` (avg. ${PESO(t / list.length)})` : ''}.` };
    }
    if (has(/\b(summary|brief|overview|status|update|kumusta|how are we)\b/)) return { text: c.headline };

    return { text: 'I’m not sure I understood that. Try “best seller this week”, “sales yesterday”, “rush hour” or “what should I prepare for tomorrow?”. Type “help” for more examples.' };
  }

  /* ------------------------------------------------------------------ UI */
  const CSS = `
  #ai-insights{--p:#9B000E;--pc:#C4161C;--ink:#231915;--mut:#5C403D;--line:#E5BDB9;--soft:#FFF1EC;--good:#006D30;--goodbg:#E6F7EA;--warn:#904D00;--warnbg:#FFF0E0}
  .aiq{background:#fff;border:1px solid var(--line);border-radius:16px;padding:24px;display:flex;flex-direction:column;gap:20px;color:var(--ink)}
  .aiq *{box-sizing:border-box}
  .aiq-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:12px}
  .aiq-title{display:flex;align-items:center;gap:10px;font-family:Lora,Georgia,serif;font-size:22px;font-weight:600;margin:0}
  .aiq-badge{font:600 11px/1 Inter,system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;background:var(--soft);color:var(--p);border:1px solid var(--line);border-radius:999px;padding:5px 9px}
  .aiq-sub{font:400 13px/1.4 Inter,system-ui,sans-serif;color:var(--mut);margin:4px 0 0}
  .aiq-btn{font:600 13px/1 Inter,system-ui,sans-serif;border:1px solid var(--line);background:#fff;color:var(--p);border-radius:10px;padding:9px 14px;cursor:pointer}
  .aiq-btn:hover{background:var(--soft)}
  .aiq-btn.pri{background:var(--p);border-color:var(--p);color:#fff}.aiq-btn.pri:hover{background:var(--pc)}
  .aiq-brief{background:var(--soft);border:1px solid var(--line);border-left:4px solid var(--p);border-radius:10px;padding:14px 16px;font:500 15px/1.55 Inter,system-ui,sans-serif;margin:0}
  .aiq-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px}
  .aiq-card{border:1px solid var(--line);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:6px;background:#fff}
  .aiq-card.good{border-left:4px solid var(--good)}.aiq-card.warn{border-left:4px solid #D9822B}.aiq-card.info{border-left:4px solid #0065AF}
  .aiq-card h3{margin:0;font:600 14px/1.3 Inter,system-ui,sans-serif;display:flex;gap:8px;align-items:flex-start}
  .aiq-card h3 .material-symbols-outlined{font-size:20px;flex:none}
  .aiq-card.good h3 .material-symbols-outlined{color:var(--good)}.aiq-card.warn h3 .material-symbols-outlined{color:var(--warn)}.aiq-card.info h3 .material-symbols-outlined{color:#0065AF}
  .aiq-card p{margin:0;font:400 13px/1.5 Inter,system-ui,sans-serif;color:var(--mut)}
  .aiq-two{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  @media(max-width:1000px){.aiq-two{grid-template-columns:1fr}}
  .aiq-panel{border:1px solid var(--line);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:10px;min-width:0}
  .aiq-panel h3{margin:0;font:600 15px/1.3 Inter,system-ui,sans-serif}
  .aiq-prep{width:100%;border-collapse:collapse;font:400 13px Inter,system-ui,sans-serif}
  .aiq-prep th{text-align:left;color:var(--mut);font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.04em;padding:4px 0;border-bottom:1px solid var(--line)}
  .aiq-prep td{padding:7px 0;border-bottom:1px solid #F7E4DD}.aiq-prep td:last-child,.aiq-prep th:last-child{text-align:right;font-variant-numeric:tabular-nums}
  .aiq-chat{display:flex;flex-direction:column;gap:10px;max-height:260px;min-height:96px;overflow-y:auto;padding-right:4px}
  .aiq-msg{font:400 13px/1.5 Inter,system-ui,sans-serif;border-radius:10px;padding:9px 12px;max-width:94%}
  .aiq-msg.u{align-self:flex-end;background:var(--p);color:#fff}
  .aiq-msg.a{align-self:flex-start;background:var(--soft);border:1px solid var(--line)}
  .aiq-msg ol,.aiq-msg ul{margin:6px 0 0;padding-left:18px}.aiq-msg li{margin:2px 0}
  .aiq-chips{display:flex;flex-wrap:wrap;gap:6px}
  .aiq-chip{font:500 12px/1 Inter,system-ui,sans-serif;border:1px solid var(--line);background:#fff;color:var(--mut);border-radius:999px;padding:7px 11px;cursor:pointer}
  .aiq-chip:hover{border-color:var(--p);color:var(--p)}
  .aiq-ask{display:flex;gap:8px}
  .aiq-ask input{flex:1;min-width:0;font:400 14px Inter,system-ui,sans-serif;border:1px solid var(--line);border-radius:10px;padding:10px 12px;background:#fff;color:var(--ink)}
  .aiq-ask input:focus{outline:2px solid var(--p);outline-offset:1px}
  .aiq-foot{font:400 12px/1.4 Inter,system-ui,sans-serif;color:var(--mut);margin:0}
  `;

  const CHIPS = ['What sold best this week?', 'How much did we make yesterday?', 'When is our rush hour?', 'What should I prepare for tomorrow?', 'Which item sells slowest?', 'Give me tips to increase sales'];

  function render(c) {
    const fc = c.forecast;
    return `<div class="aiq">
      <div class="aiq-head">
        <div>
          <h2 class="aiq-title"><span class="material-symbols-outlined" style="color:var(--p)">auto_awesome</span>AI Sales Insights <span class="aiq-badge">Assistive</span></h2>
          <p class="aiq-sub">Plain-language analysis of your own sales data. Runs on this device; nothing is sent anywhere.</p>
        </div>
        <button type="button" class="aiq-btn" data-aiq="refresh">Refresh</button>
      </div>
      <p class="aiq-brief">${esc(c.headline)}</p>
      <div class="aiq-grid">${c.insights.map(i => `<article class="aiq-card ${i.tone}"><h3><span class="material-symbols-outlined" aria-hidden="true">${i.icon}</span><span>${esc(i.title)}</span></h3><p>${esc(i.text)}</p></article>`).join('')
        || '<p class="aiq-sub">Not enough sales yet. Insights appear as orders come in.</p>'}</div>
      <div class="aiq-two">
        <section class="aiq-panel" aria-label="Tomorrow forecast">
          <h3>Tomorrow’s forecast${fc ? ' · ' + esc(fc.weekday) : ''}</h3>
          ${fc ? `<p class="aiq-sub" style="margin:0">Expect about <b>${PESO0(fc.sales)}</b> from ~${Math.round(fc.orders)} orders, based on ${esc(fc.label)}.</p>
          <table class="aiq-prep"><thead><tr><th>Suggested prep</th><th>Qty</th></tr></thead><tbody>${fc.prep.slice(0, 6).map(p => `<tr><td>${esc(p.name)}</td><td>${p.prep}</td></tr>`).join('')}</tbody></table>
          <p class="aiq-foot">Prep includes a 10% buffer. Estimates improve with more sales history.</p>` : '<p class="aiq-sub">Needs a few days of sales to forecast.</p>'}
        </section>
        <section class="aiq-panel" aria-label="Ask the assistant">
          <h3>Ask your sales assistant</h3>
          <div class="aiq-chat" id="aiq-chat" aria-live="polite"><div class="aiq-msg a">Hi! Ask me about sales, best sellers, rush hours or what to prepare. English or Tagalog works.</div></div>
          <div class="aiq-chips">${CHIPS.map(t => `<button type="button" class="aiq-chip" data-aiq="chip">${esc(t)}</button>`).join('')}</div>
          <form class="aiq-ask" id="aiq-form" autocomplete="off"><input id="aiq-input" type="text" placeholder="e.g. Ilan ang nabenta na chicken ngayong linggo?" aria-label="Ask a question about your sales"><button class="aiq-btn pri" type="submit">Ask</button></form>
        </section>
      </div>
      <p class="aiq-foot">Insights are suggestions generated from recorded orders. Use your own judgment for stock and pricing decisions.</p>
    </div>`;
  }

  function mount(id = 'ai-insights') {
    const root = document.getElementById(id);
    if (!root) return;
    if (!document.getElementById('aiq-style')) { const s = document.createElement('style'); s.id = 'aiq-style'; s.textContent = CSS; document.head.appendChild(s); }
    const draw = () => {
      let ctx;
      try { ctx = analyze(CQ.orders(), CQ.get('menu', [])); }
      catch (e) { root.innerHTML = '<div class="aiq"><p class="aiq-sub">Insights are unavailable right now.</p></div>'; console.error(e); return; }
      root.innerHTML = render(ctx);
      const chat = root.querySelector('#aiq-chat'), input = root.querySelector('#aiq-input');
      const say = (who, html) => { const d = document.createElement('div'); d.className = 'aiq-msg ' + who; d.innerHTML = html; chat.appendChild(d); chat.scrollTop = chat.scrollHeight; };
      const ask = text => {
        if (!text.trim()) return;
        say('u', esc(text));
        const r = answer(text, analyze(CQ.orders(), CQ.get('menu', [])));
        say('a', esc(r.text) + (r.lines ? '<ul>' + r.lines.map(l => `<li>${esc(l)}</li>`).join('') + '</ul>' : ''));
      };
      root.querySelector('#aiq-form').onsubmit = e => { e.preventDefault(); ask(input.value); input.value = ''; };
      root.querySelectorAll('[data-aiq=chip]').forEach(b => b.onclick = () => ask(b.textContent));
      root.querySelector('[data-aiq=refresh]').onclick = draw;
    };
    draw();
  }

  return { analyze, answer, mount, periodOf };
})();

if (typeof document !== 'undefined' && typeof CQ !== 'undefined') CQInsights.mount('ai-insights');
if (typeof module !== 'undefined') module.exports = CQInsights;
