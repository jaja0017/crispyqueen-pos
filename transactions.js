CQ.seed(); CQ.sidebar();
const $ = CQ.$, DAY = 864e5;
const orders = CQ.orders().slice().reverse();
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const startOf = str => new Date(str + 'T00:00:00').getTime();
const PRESETS = { daily: 0, weekly: 6, monthly: 29 };
let query = '', current = null;

function setPreset(p) {
  const today = new Date();
  $('tx-to').value = ymd(today);
  $('tx-from').value = ymd(new Date(today.getTime() - PRESETS[p] * DAY));
  document.querySelectorAll('.tx-tab').forEach(b => {
    const on = b.dataset.period === p;
    b.setAttribute('aria-selected', on);
    b.className = 'tx-tab px-4 py-1.5 rounded-sm font-label text-label-lg ' + (on ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface');
  });
}
function render() {
  let from = startOf($('tx-from').value), to = startOf($('tx-to').value) + DAY - 1;
  if (from > to) [from, to] = [startOf($('tx-to').value), startOf($('tx-from').value) + DAY - 1];
  const list = orders.filter(o => o.ts >= from && o.ts <= to &&
    (o.id.toLowerCase().includes(query) || o.items.some(i => i.name.toLowerCase().includes(query))));
  const live = list.filter(o => !o.voided);
  $('tx-count').textContent = list.length + ' order' + (list.length === 1 ? '' : 's') + ' · ' + CQ.peso(CQ.sum(live)) + ' in sales' + (list.length - live.length ? ' (' + (list.length - live.length) + ' voided, excluded)' : '');
  $('tx-tbody').innerHTML = list.length ? list.map(o => `
    <tr class="hover:bg-surface-container-low transition-colors duration-state-change ${o.voided ? 'opacity-60' : ''}">
      <td class="px-5 py-3.5 font-mono text-mono-md text-primary">${o.id}${o.voided ? ' <span class="text-error text-label-sm">VOID</span>' : ''}</td>
      <td class="px-5 py-3.5 text-body-md text-on-surface-variant tabular-nums">${CQ.when(o.ts)}</td>
      <td class="px-5 py-3.5 text-body-md text-on-surface">${o.items.map(i => i.qty + 'x ' + i.name).join(', ')}</td>
      <td class="px-5 py-3.5 text-body-md font-title text-on-surface tabular-nums text-right ${o.voided ? 'line-through' : ''}">${CQ.peso(o.total)}</td>
      <td class="px-5 py-3.5 text-right"><button type="button" onclick="openReceipt('${o.id}')" class="px-3 py-1.5 rounded-md border border-outline-variant bg-surface-container-lowest text-on-surface font-label text-label-md hover:bg-surface-container">View</button></td>
    </tr>`).join('') : '<tr><td colspan="5" class="px-5 py-10 text-center text-body-md text-on-surface-variant">No orders match these dates or search.</td></tr>';
}
window.openReceipt = id => {
  const o = orders.find(x => x.id === id); if (!o) return;
  current = id;
  $('tx-modal-id').textContent = o.id + ' · ' + CQ.when(o.ts);
  $('tx-modal-items').innerHTML = o.items.map(i => `<div class="flex justify-between"><span>${i.qty}x ${i.name}</span><span class="tabular-nums">${CQ.peso(i.price * i.qty)}</span></div>`).join('')
    + (o.disc ? `<div class="flex justify-between text-success"><span>Discount (${o.disc * 100}%)</span><span></span></div>` : '');
  $('tx-modal-vat').textContent = CQ.peso(o.total * 12 / 112);
  $('tx-modal-total').textContent = CQ.peso(o.total);
  $('tx-modal-status').classList.toggle('hidden', !o.voided);
  $('void-btn').classList.toggle('hidden', !!o.voided);
  $('tx-modal').classList.remove('hidden');
};
const close = () => $('tx-modal').classList.add('hidden');
$('close-tx-modal').addEventListener('click', close);
$('tx-modal').addEventListener('click', e => { if (e.target === $('tx-modal')) close(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
$('void-btn').onclick = () => {
  if (!confirm('Void ' + current + '? It will be removed from all sales totals.')) return;
  CQ.voidOrder(current);
  const o = orders.find(x => x.id === current); o.voided = true;
  close(); render(); CQ.toast(current + ' voided');
};
document.querySelectorAll('.tx-tab').forEach(btn => btn.addEventListener('click', () => { setPreset(btn.dataset.period); render(); }));
['tx-from', 'tx-to'].forEach(id => $(id).addEventListener('change', () => {
  document.querySelectorAll('.tx-tab').forEach(b => { b.setAttribute('aria-selected', false); b.className = 'tx-tab px-4 py-1.5 rounded-sm font-label text-label-lg text-on-surface-variant hover:text-on-surface'; });
  render();
}));
$('tx-search').addEventListener('input', e => { query = e.target.value.toLowerCase().trim(); render(); });
setPreset('daily'); render();
CQ.onChange(() => { orders.splice(0, orders.length, ...CQ.orders().slice().reverse()); render(); });