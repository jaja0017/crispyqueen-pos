/*
 * Crispy Queen POS — Assistive Voice Ordering (Cashier)
 *
 * Press the mic, say an order ("two chicken, one burger steak at isang tubig"), review what was
 * heard, then confirm to add it to the cart. Understands English and Tagalog/Taglish numbers.
 * Also supports "remove chicken", "alis ang water", "clear order".
 *
 * - Uses the browser's Web Speech API (Chrome / Edge / Safari). Needs https:// or localhost.
 * - Where speech is unavailable (e.g. Firefox) the same box accepts typed text.
 * - The cashier always confirms before anything touches the cart (assistive, not automatic).
 *
 * Load after the page's own script in cashier_newOrder.html (it uses cart, menuItems,
 * saveCart, renderCart and notice from that page).
 */
const CQVoice = (() => {
  /* ---------------------------------------------------------------- parser */
  const NUM = {
    a: 1, an: 1, one: 1, isa: 1, isang: 1, uno: 1,
    two: 2, dalawa: 2, dalawang: 2, dos: 2, to: 2, too: 2,
    three: 3, tatlo: 3, tatlong: 3, tres: 3,
    four: 4, apat: 4, kuwatro: 4, for: 4,
    five: 5, lima: 5, limang: 5, singko: 5,
    six: 6, anim: 6, animna: 6, sais: 6,
    seven: 7, pito: 7, pitong: 7, siyete: 7,
    eight: 8, walo: 8, walong: 8, otso: 8,
    nine: 9, siyam: 9, siyaman: 9, nuwebe: 9,
    ten: 10, sampu: 10, sampung: 10, diyes: 10,
    eleven: 11, twelve: 12, dosena: 12, dozen: 12
  };
  /* spoken nicknames -> words that appear in the menu item name */
  const ALIASES = [
    [['crispy chicken', 'fried chicken', 'chicken', 'manok'], 'chicken'],
    [['pork chop', 'porkchop', 'pork chops', 'porkchops', 'pork shop', 'porc chop', 'pork chap'], 'porkchop'],
    [['hot dog', 'hotdog', 'hotdogs', 'hot dogs', 'juicy hotdog', 'juicy hot dog'], 'hotdog'],
    [['meatballs', 'meatball', 'meat balls', 'meat ball', 'bola bola', 'bola-bola', 'pork meatballs'], 'meatballs'],
    [['embutido', 'imbutido', 'embutido pork', 'pork embutido', 'umbutido'], 'embutido'],
    [['burger steak', 'burger stake', 'burgers steak', 'burgersteak', 'burger', 'burgers', 'steak'], 'burger steak'],
    [['bottled water', 'water', 'tubig', 'mineral water', 'bottle water'], 'water']
  ];
  const ADD_WORDS = new Set(['add', 'order', 'give', 'get', 'i', 'want', 'need', 'like', 'would', 'me', 'please', 'pa', 'po', 'ng', 'ang', 'ung', 'yung', 'mga', 'of', 'the', 'some', 'and', 'at', 'tapos', 'saka', 'plus', 'with', 'then', 'also', 'din', 'rin', 'meal', 'meals', 'piece', 'pieces', 'pcs', 'pc', 'order', 'orders', 'bili', 'bibili', 'kuha', 'lang', 'pang']);
  const REMOVE_RE = /\b(remove|delete|cancel|take out|alis|tanggal|tanggalin|bawas|wag|huwag)\b/;
  const CLEAR_RE = /\b(clear|reset|empty|start over|new order)\b|\b(alisin|burahin)\s+(lahat|ang order|order)\b/;
  const PAY_RE = /\b(checkout|check out|proceed|pay|payment|bayad|bayaran|tapos na|that'?s all|yun lang|iyon lang|done)\b/;

  const norm = s => s.toLowerCase().replace(/[₱$]/g, ' ').replace(/[,.;!?]/g, ' , ').replace(/\bx\s*(\d+)\b/g, ' $1 ').replace(/(\d+)\s*x\b/g, ' $1 ')
    .replace(/[^a-z0-9ñ',\- ]/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();

  /* menu -> [{ item, phrases }] where phrases are things a cashier might say for it */
  function lexicon(menu) {
    return menu.map(item => {
      const name = norm(item.name).replace(/,/g, '').trim();
      const nameSq = name.replace(/ /g, '');
      const phrases = new Set([name, nameSq]);
      ALIASES.forEach(([list, key]) => {
        if (name.includes(key) || nameSq.includes(key.replace(/ /g, ''))) list.forEach(p => phrases.add(norm(p).replace(/,/g, '').trim()));
      });
      /* any distinctive single word of the name (e.g. "chicken") if no other item shares it */
      name.split(' ').filter(w => w.length > 3).forEach(w => {
        if (!menu.some(o => o !== item && norm(o.name).split(' ').includes(w))) phrases.add(w);
      });
      return { item, phrases: [...phrases].filter(Boolean).sort((a, b) => b.length - a.length) };
    });
  }

  /* longest phrase wins at a given token position */
  function matchAt(tokens, i, lex) {
    let best = null;
    lex.forEach(({ item, phrases }) => phrases.forEach(p => {
      const pt = p.split(' ');
      if (pt.every((w, k) => tokens[i + k] === w) && (!best || pt.length > best.len)) best = { item, len: pt.length };
    }));
    return best;
  }

  const numOf = t => (/^\d{1,2}$/.test(t) ? parseInt(t, 10) : NUM[t] ?? null);

  /* Returns { action: 'add'|'remove'|'clear'|'pay'|'none', lines:[{item,qty}], unknown:[], unavailable:[] } */
  function parse(text, menu) {
    const t = norm(text);
    const res = { text, action: 'add', lines: [], unknown: [], unavailable: [] };
    if (!t) return { ...res, action: 'none' };
    if (CLEAR_RE.test(t)) return { ...res, action: 'clear' };

    const removing = REMOVE_RE.test(t);
    const clean = t.replace(REMOVE_RE, ' ').replace(/\s+/g, ' ');
    const tokens = clean.split(' ').filter(Boolean);
    const lex = lexicon(menu);
    let pending = null;
    const add = (item, qty, explicit) => {
      if (item.available === false) { if (!res.unavailable.includes(item.name)) res.unavailable.push(item.name); return; }
      const ex = res.lines.find(l => l.item.id === item.id);
      if (ex) { ex.qty += qty; ex.explicit = ex.explicit || explicit; } else res.lines.push({ item, qty, explicit });
    };

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok === ',') { continue; } /* a comma ends nothing: "two, chicken" still means 2 chicken */
      const m = matchAt(tokens, i, lex);
      if (m) {
        let qty = pending, used = m.len;
        /* "chicken two" / "chicken 2": a number right after the item, when none came before it */
        if (qty === null) {
          let j = i + m.len; while (tokens[j] === ',') j++;
          const nx = numOf(tokens[j]);
          const fuzzy = ['a', 'an', 'to', 'too', 'for'].includes(tokens[j]);
          if (nx !== null && !fuzzy && !matchAt(tokens, j + 1, lex)) { qty = nx; used = j - i + 1; }
        }
        add(m.item, qty ?? 1, qty !== null);
        pending = null; i += used - 1;
        continue;
      }
      const n = numOf(tok);
      if (n !== null && !(tok === 'to' || tok === 'too' || tok === 'for')) { pending = n; continue; }
      if ((tok === 'to' || tok === 'too' || tok === 'for') && matchAt(tokens, i + 1, lex)) { pending = tok === 'for' ? 4 : 2; continue; } /* "to chicken" misheard for "two chicken" */
      if (!ADD_WORDS.has(tok) && !/^\d+$/.test(tok)) res.unknown.push(tok);
    }
    if (removing) res.action = 'remove';
    if (!res.lines.length && !res.unavailable.length && PAY_RE.test(t)) res.action = 'pay';
    else if (!res.lines.length && !res.unavailable.length) res.action = 'none';
    return res;
  }

  /* ---------------------------------------------------------------- UI */
  const CSS = `
  .vo-mic{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--border,#f1d9d5);background:#fff;color:var(--maroon,#9b0f1a);border-radius:10px;padding:0 14px;height:42px;font-weight:600;font-size:14px;cursor:pointer;white-space:nowrap}
  .vo-mic:hover{background:var(--pink,#fde9e5)}
  .vo-mic.on{background:var(--maroon,#9b0f1a);color:#fff;border-color:var(--maroon,#9b0f1a)}
  .vo-mic.on .vo-dot{background:#fff;animation:vopulse 1s infinite}
  .vo-dot{width:9px;height:9px;border-radius:50%;background:var(--maroon,#9b0f1a)}
  @keyframes vopulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(1.5)}}
  .vo-panel{background:#fff;border:1px solid var(--border,#f1d9d5);border-left:4px solid var(--maroon,#9b0f1a);border-radius:12px;padding:14px 16px;margin:0 0 14px;display:none;flex-direction:column;gap:10px}
  .vo-panel.open{display:flex}
  .vo-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .vo-title{font-weight:700;font-size:14px;margin:0;flex:1}
  .vo-lang{border:1px solid var(--border,#f1d9d5);border-radius:8px;padding:6px 8px;background:#fff;color:inherit;font-size:13px}
  .vo-x{border:0;background:transparent;font-size:20px;line-height:1;color:var(--muted,#7a6a6a);padding:2px 6px}
  .vo-heard{font-size:15px;min-height:22px;color:var(--text,#2b1a1a)}
  .vo-heard i{color:var(--muted,#7a6a6a)}
  .vo-parsed{display:flex;flex-direction:column;gap:6px}
  .vo-line{display:flex;align-items:center;gap:10px;background:var(--pink,#fde9e5);border-radius:8px;padding:7px 10px;font-size:14px}
  .vo-line b{min-width:28px;color:var(--maroon,#9b0f1a)}
  .vo-line span{flex:1}.vo-line em{font-style:normal;font-weight:600}
  .vo-line button{border:1px solid var(--border,#f1d9d5);background:#fff;border-radius:6px;width:26px;height:26px;color:var(--maroon,#9b0f1a)}
  .vo-warn{font-size:13px;color:#904D00;background:#FFF0E0;border-radius:8px;padding:7px 10px}
  .vo-type{display:flex;gap:8px}
  .vo-type input{flex:1;min-width:0;border:1px solid var(--border,#f1d9d5);border-radius:8px;padding:9px 11px;font-size:14px}
  .vo-btn{border:1px solid var(--border,#f1d9d5);background:#fff;color:var(--maroon,#9b0f1a);border-radius:8px;padding:9px 14px;font-weight:600;font-size:14px}
  .vo-btn.pri{background:var(--maroon,#9b0f1a);border-color:var(--maroon,#9b0f1a);color:#fff}
  .vo-btn:disabled{opacity:.45;cursor:not-allowed}
  .vo-hint{font-size:12px;color:var(--muted,#7a6a6a);margin:0}
  `;

  let api;
  function init() {
    if (typeof cart === 'undefined' || typeof menuItems === 'undefined') return;
    const tools = document.querySelector('.tools');
    const productsEl = document.getElementById('products');
    if (!tools || !productsEl) return;

    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const mic = document.createElement('button');
    mic.type = 'button'; mic.className = 'vo-mic'; mic.id = 'voMic';
    mic.setAttribute('aria-label', 'Voice order');
    mic.innerHTML = '<span class="vo-dot" aria-hidden="true"></span><span class="vo-mic-t">Voice order</span>';
    tools.appendChild(mic);

    const panel = document.createElement('section');
    panel.className = 'vo-panel'; panel.setAttribute('aria-label', 'Voice order assistant');
    panel.innerHTML = `
      <div class="vo-row">
        <h3 class="vo-title">Voice order assistant</h3>
        <select class="vo-lang" id="voLang" aria-label="Speech language">
          <option value="en-PH">English (PH)</option><option value="fil-PH">Filipino</option><option value="en-US">English (US)</option>
        </select>
        <button type="button" class="vo-x" id="voClose" aria-label="Close voice assistant">×</button>
      </div>
      <div class="vo-heard" id="voHeard" aria-live="polite"><i>${SR ? 'Press “Speak” and say the order, e.g. “two chicken, one burger steak and isang tubig”.' : 'Voice input is not supported in this browser. Type the order below instead.'}</i></div>
      <div class="vo-parsed" id="voParsed"></div>
      <div class="vo-type"><input id="voText" type="text" placeholder="…or type: 2 chicken, 1 porkchop, 3 water" aria-label="Type an order"><button type="button" class="vo-btn" id="voGo">Understand</button></div>
      <div class="vo-row">
        <button type="button" class="vo-btn" id="voListen"${SR ? '' : ' disabled'}>Speak</button>
        <button type="button" class="vo-btn pri" id="voApply" disabled>Add to order</button>
        <button type="button" class="vo-btn" id="voDiscard" disabled>Discard</button>
      </div>
      <p class="vo-hint">Nothing is added until you confirm. Say “remove chicken” or “clear order” to change the cart. Voice works best on https or localhost.</p>`;
    productsEl.parentNode.insertBefore(panel, productsEl);

    const $ = id => panel.querySelector('#' + id);
    const heard = $('voHeard'), parsedEl = $('voParsed'), apply = $('voApply'), discard = $('voDiscard'), listen = $('voListen'), text = $('voText'), lang = $('voLang');
    try { const sv = localStorage.getItem('cq_voice_lang'); if (sv) lang.value = sv; } catch (e) { /* ignore */ }
    lang.onchange = () => { try { localStorage.setItem('cq_voice_lang', lang.value); } catch (e) { /* ignore */ } };

    let result = null, rec = null, listening = false;
    const say = msg => { if (typeof notice !== 'undefined' && notice) notice.textContent = msg; };
    const setListening = on => {
      listening = on; mic.classList.toggle('on', on);
      mic.querySelector('.vo-mic-t').textContent = on ? 'Speak now…' : 'Voice order';
      listen.textContent = on ? 'Stop' : 'Speak';
    };

    function show(r) {
      result = r;
      const bits = [];
      if (r.action === 'clear') bits.push('<div class="vo-warn" style="background:#fde9e5;color:#7d0b14">Clear the whole current order?</div>');
      if (r.action === 'pay') bits.push('<div class="vo-warn" style="background:#e7f6ee;color:#1f8a4c">Proceed to payment with the current order?</div>');
      r.lines.forEach((l, i) => bits.push(`<div class="vo-line"><b>${r.action === 'remove' && !l.explicit ? 'all' : l.qty + '×'}</b><span>${esc(l.item.name)} <em>${peso(l.item.price * l.qty)}</em></span><button type="button" data-d="${i}" aria-label="Decrease ${esc(l.item.name)}">−</button><button type="button" data-u="${i}" aria-label="Increase ${esc(l.item.name)}">+</button></div>`));
      if (r.unavailable.length) bits.push(`<div class="vo-warn">Out of stock / unavailable: ${esc(r.unavailable.join(', '))}</div>`);
      if (r.unknown.length && r.action !== 'clear') bits.push(`<div class="vo-warn">Not recognised: “${esc(r.unknown.join(' '))}”. Say it again or tap the item on the menu.</div>`);
      if (!bits.length) bits.push('<div class="vo-warn">I didn’t catch any menu items. Try again, e.g. “two chicken and one water”.</div>');
      parsedEl.innerHTML = bits.join('');
      const act = r.action === 'clear' || r.action === 'pay' || r.lines.length > 0;
      apply.disabled = !act; discard.disabled = false;
      apply.textContent = r.action === 'remove' ? 'Remove from order' : r.action === 'clear' ? 'Clear order' : r.action === 'pay' ? 'Proceed to payment' : 'Add to order';
    }
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const peso = n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    function understand(t) {
      heard.textContent = t ? '“' + t + '”' : '';
      const r = parse(t, menuItems);
      /* not an order command: let the cashier assistant answer it (prices, availability, change...) */
      if (typeof CQAssistant !== 'undefined' && t && (r.action === 'none' || CQAssistant.isQuestion(t))) {
        result = null; apply.disabled = true; discard.disabled = false; apply.textContent = 'Add to order';
        parsedEl.innerHTML = '<div class="vo-line" style="display:block">' + CQAssistant.answerHTML(t) + '</div>';
        return;
      }
      show(r);
    }
    function reset() { result = null; parsedEl.innerHTML = ''; apply.disabled = true; discard.disabled = true; apply.textContent = 'Add to order'; }

    parsedEl.addEventListener('click', e => {
      const d = e.target.closest('[data-d]'), u = e.target.closest('[data-u]');
      if (!result || (!d && !u)) return;
      const l = result.lines[Number((d || u).dataset.d ?? (d || u).dataset.u)];
      if (!l) return;
      l.qty += u ? 1 : -1;
      if (l.qty < 1) result.lines.splice(result.lines.indexOf(l), 1);
      show(result);
    });

    apply.onclick = () => {
      if (!result) return;
      const r = result;
      if (r.action === 'clear') { cart.items = []; saveCart(); renderCart(); say('Order cleared by voice.'); }
      else if (r.action === 'pay') { if (cart.items.length) { location.href = 'cashier_proceedPayment.html'; return; } say('The order is empty.'); }
      else if (r.action === 'remove') {
        r.lines.forEach(l => {
          const ex = cart.items.find(x => x.id === l.item.id); if (!ex) return;
          ex.quantity -= l.explicit ? l.qty : ex.quantity; /* “remove chicken” with no number removes the whole line */ if (ex.quantity < 1) cart.items = cart.items.filter(x => x !== ex);
        });
        saveCart(); renderCart(); say('Order updated by voice.');
      } else {
        r.lines.forEach(l => {
          const ex = cart.items.find(x => x.id === l.item.id);
          if (ex) ex.quantity += l.qty; else cart.items.push({ id: l.item.id, name: l.item.name, price: l.item.price, quantity: l.qty });
        });
        saveCart(); renderCart();
        say(r.lines.map(l => l.qty + '× ' + l.item.name).join(', ') + ' added by voice.');
      }
      heard.innerHTML = '<i>Done. Press “Speak” for the next item.</i>'; text.value = ''; reset();
    };
    discard.onclick = () => { heard.innerHTML = '<i>Discarded.</i>'; text.value = ''; reset(); };
    $('voGo').onclick = () => { if (text.value.trim()) understand(text.value); };
    text.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (text.value.trim()) understand(text.value); } });

    function startListening() {
      if (!SR) { panel.classList.add('open'); text.focus(); return; }
      if (listening) { rec && rec.stop(); return; }
      rec = new SR(); rec.lang = lang.value; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      let finalText = '';
      rec.onstart = () => { setListening(true); heard.innerHTML = '<i>Speak now…</i>'; reset(); };
      rec.onresult = ev => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) { const tr = ev.results[i][0].transcript; if (ev.results[i].isFinal) finalText += tr + ' '; else interim += tr; }
        heard.textContent = '“' + (finalText + interim).trim() + '”';
      };
      rec.onerror = ev => {
        const msg = { 'not-allowed': 'Microphone access was blocked. Allow the microphone for this site, or type the order below.', 'service-not-allowed': 'Microphone access was blocked. Allow the microphone for this site, or type the order below.', 'no-speech': 'I didn’t hear anything. Press Speak and try again.', 'audio-capture': 'No microphone found.', 'network': 'Speech service is unreachable (needs internet). Type the order below.' }[ev.error] || 'Voice input error: ' + ev.error;
        heard.innerHTML = '<i>' + esc(msg) + '</i>';
      };
      rec.onend = () => { setListening(false); if (finalText.trim()) understand(finalText.trim()); };
      try { rec.start(); } catch (e) { setListening(false); }
    }

    api.submit = t => { panel.classList.add('open'); text.value = t; understand(t); };
    mic.onclick = () => { if (!panel.classList.contains('open')) panel.classList.add('open'); startListening(); };
    listen.onclick = startListening;
    $('voClose').onclick = () => { if (rec && listening) rec.stop(); panel.classList.remove('open'); reset(); };
  }

  /* items mentioned in free text (used by the cashier assistant) */
  function findItems(text, menu) {
    const tokens = norm(text).split(' ').filter(Boolean), lex = lexicon(menu), out = [];
    for (let i = 0; i < tokens.length; i++) { const m = matchAt(tokens, i, lex); if (m) { if (!out.includes(m.item)) out.push(m.item); i += m.len - 1; } }
    return out;
  }
  api = { parse, init, findItems, submit: null };
  return api;
})();

if (typeof document !== 'undefined') CQVoice.init();
if (typeof module !== 'undefined') module.exports = CQVoice;
