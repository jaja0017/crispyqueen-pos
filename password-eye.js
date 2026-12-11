/* Adds a show/hide (eye) button inside every password box on the page */
(function () {
  const svg = d => '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const EYE = svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>');
  const EYE_OFF = svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/>');

  document.querySelectorAll('input[type="password"]').forEach(input => {
    const box = document.createElement('div');
    box.style.cssText = 'position:relative;display:block';
    input.before(box);
    box.appendChild(input);
    input.style.paddingRight = '44px';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.style.cssText = 'position:absolute;top:50%;right:6px;transform:translateY(-50%);display:flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:0;background:none;color:#7a6a6a;cursor:pointer';
    const show = visible => {
      input.type = visible ? 'text' : 'password';
      btn.innerHTML = visible ? EYE_OFF : EYE;
      btn.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    };
    btn.addEventListener('click', () => show(input.type === 'password'));
    if (input.form) input.form.addEventListener('reset', () => show(false));
    show(false);
    box.appendChild(btn);
  });
})();
