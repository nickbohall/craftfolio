// @ts-nocheck
export function showDialog(kind, title, message, buttons) {
  const wrap = document.createElement('div');
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', title ?? 'Options');
  wrap.dataset.testid = `native-${kind}`;
  wrap.style.cssText = `position:fixed;inset:0;z-index:99999;background:#0006;display:flex;justify-content:center;align-items:${kind === 'sheet' ? 'flex-end' : 'center'};font-family:system-ui;padding:12px`;
  const box = document.createElement('div');
  box.style.cssText = 'background:#f7f7f7;border-radius:14px;width:100%;max-width:300px;text-align:center;overflow:hidden';
  if (title) box.innerHTML += '<div data-t style="font-weight:600;padding:18px 16px 4px"></div>';
  if (message) box.innerHTML += '<div data-m style="font-size:13px;padding:0 16px 16px;white-space:pre-line"></div>';
  if (title) box.querySelector('[data-t]').textContent = title;
  if (message) box.querySelector('[data-m]').textContent = message;
  for (const b of buttons) {
    const el = document.createElement('button');
    el.textContent = b.text ?? 'OK';
    el.style.cssText = `display:block;width:100%;padding:12px;border:0;border-top:1px solid #0002;background:none;font-size:16px;color:${b.style === 'destructive' ? '#d33' : '#07f'};font-weight:${b.style === 'cancel' ? 600 : 400}`;
    el.onclick = () => { wrap.remove(); b.onPress?.(); };
    box.appendChild(el);
  }
  wrap.appendChild(box);
  document.body.appendChild(wrap);
}
