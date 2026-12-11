CQ.seed(); CQ.sidebar(); CQ.onChange(() => { const m = document.getElementById('pdf-modal'); if (m && !m.classList.contains('hidden')) { window.__reloadAfterStatement = true; } else location.reload(); }); /* never reload while the statement is open (it would blank the print/save) */

    const reportData = CQ.report();
let curPeriod = 'daily';
function renderReport(period) {
      const data = reportData[period]; curPeriod = period;
      document.getElementById('kpi-sales-label').textContent = data.salesLabel;
      document.getElementById('kpi-sales-value').textContent = data.salesValue;
      document.getElementById('kpi-orders-value').textContent = data.ordersValue;
      document.getElementById('kpi-high-value').textContent = data.highValue;

      document.getElementById('report-thead').innerHTML = `
        <tr>
          ${data.headers.map((h, i) => `<th scope="col" class="px-5 py-3.5 text-label-md font-label text-on-surface-variant uppercase ${i === data.headers.length - 1 ? 'text-right' : ''}">${h}</th>`).join('')}
        </tr>
      `;
      document.getElementById('report-tbody').innerHTML = data.rows.map(r => `
        <tr class="hover:bg-surface-container-low transition-colors duration-state-change">
          ${r.map((cell, i) => `<td class="px-5 py-3.5 text-body-md ${i >= 2 ? 'tabular-nums' : ''} ${i === r.length - 1 ? 'font-title text-on-surface text-right' : 'text-on-surface'}">${cell}</td>`).join('')}
        </tr>
      `).join('');
    }

    document.querySelectorAll('.period-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.period-tab').forEach(b => {
          const active = b === btn;
          b.setAttribute('aria-selected', active);
          b.className = active
            ? 'period-tab px-4 py-1.5 rounded-sm bg-primary text-on-primary font-label text-label-lg transition-colors duration-state-change'
            : 'period-tab px-4 py-1.5 rounded-sm text-on-surface-variant hover:text-on-surface font-label text-label-lg transition-colors duration-state-change';
        });
        renderReport(btn.dataset.period);
      });
    });

    const pdfModal = document.getElementById('pdf-modal');
    /* print needs the statement to be a direct child of <body> (the print CSS hides every other top-level element) */
    document.body.appendChild(pdfModal);
    document.getElementById('open-pdf-preview').addEventListener('click', () => { fillPdf(); pdfModal.classList.remove('hidden'); });
    ['dismiss-pdf'].forEach(id => {
      document.getElementById(id).addEventListener('click', () => { pdfModal.classList.add('hidden'); if (window.__reloadAfterStatement) location.reload(); });
    });

    renderReport('daily');
  
function fillPdf() {
  const d = reportData[curPeriod], $ = CQ.$;
  $('pdf-period').textContent = curPeriod[0].toUpperCase() + curPeriod.slice(1) + ' Report';
  $('pdf-sub').textContent = 'Generated ' + new Date().toLocaleDateString('en-US', { dateStyle: 'long' });
  $('pdf-total-label').textContent = d.salesLabel;
  $('pdf-total').textContent = d.salesValue; $('pdf-orders').textContent = d.ordersValue;
  $('pdf-high').textContent = d.highValue; $('pdf-low').textContent = d.lowValue;
  $('pdf-thead').innerHTML = '<tr>' + d.headers.map(h => '<th scope="col">' + h + '</th>').join('') + '</tr>';
  $('pdf-tbody').innerHTML = d.rows.length
    ? d.rows.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('')
    : '<tr><td colspan="' + d.headers.length + '">No sales recorded.</td></tr>';
}
document.querySelectorAll('input[type=date]').forEach(i => { const d = new Date(); i.value = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); });