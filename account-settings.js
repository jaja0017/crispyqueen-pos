CQ.seed(); CQ.sidebar();
const a = CQ.get('admin'), pf = CQ.$('profile-form'), [n, e, p] = pf.querySelectorAll('input');
n.value = a.name; e.value = a.email; p.value = a.phone;
pf.addEventListener('submit', ev => { ev.preventDefault();
  CQ.set('admin', { ...CQ.get('admin'), name: n.value, email: e.value, phone: p.value });
  CQ.set('session', { ...CQ.session(), name: n.value, email: e.value });
  CQ.$('profile-saved').classList.remove('hidden'); CQ.sidebar(); });
const pwf = CQ.$('password-form');
pwf.addEventListener('submit', ev => { ev.preventDefault();
  const [cur, nw, cf] = pwf.querySelectorAll('input'), st = CQ.$('pw-status'); let msg, ok = false;
  if (cur.value !== CQ.get('admin').pw) msg = 'Current password is incorrect.';
  else if (nw.value !== cf.value) msg = 'Passwords do not match.';
  else if (nw.value.length < 8 || !/\d/.test(nw.value) || !/\W/.test(nw.value)) msg = 'Use 8+ characters with a number and a symbol.';
  else { CQ.set('admin', { ...CQ.get('admin'), pw: nw.value }); msg = 'Password updated successfully.'; ok = true; pwf.reset(); }
  st.className = 'font-label text-label-md ' + (ok ? 'text-success' : 'text-error'); st.textContent = msg; });
CQ.$('reset-demo').onclick = () => { if (confirm('Reset all demo data and log out?')) { Object.keys(localStorage).filter(k => k.startsWith('cq_')).forEach(k => localStorage.removeItem(k)); location.href = 'index.html'; } };