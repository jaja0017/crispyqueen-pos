CQ.seed();
document.getElementById('toggle-pw').addEventListener('click', () => {
  const pw = document.getElementById('password'), icon = document.getElementById('pw-icon'), hide = pw.type === 'password';
  pw.type = hide ? 'text' : 'password'; icon.textContent = hide ? 'visibility_off' : 'visibility';
});
document.getElementById('forgot-btn').addEventListener('click', () => document.getElementById('forgot-msg').classList.remove('hidden'));
document.getElementById('login-form').addEventListener('submit', e => {
  e.preventDefault();
  const err = CQ.login(document.getElementById('username').value, document.getElementById('password').value);
  if (err) return CQ.toast(err, true);
  location.href = 'admin-dashboard.html';
});

/* Scale the card down so it always fits the window (small laptops, zoomed browsers, phones) */
const card = document.getElementById('login-card');
function fitCard() {
  card.style.transform = 'none';
  const s = Math.min(1, (innerHeight - 24) / card.offsetHeight, (innerWidth - 24) / card.offsetWidth);
  card.style.transform = 'scale(' + s + ')';
}
addEventListener('resize', fitCard); fitCard();