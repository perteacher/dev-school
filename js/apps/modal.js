// 모달 · 토스트 · 작은 DOM 도우미
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

const root = () => document.getElementById('modal-root');
let current = null;

export function openModal({ k, title, body, foot = [], narrow = false, onClose, closable = true, dock = false }) {
  closeModal(true);
  const r = root();
  const m = h('div', { class: 'modal' + (narrow ? ' narrow' : ''), role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'mh' }, k ? h('div', { class: 'k', text: k }) : null, h('h2', { text: title })),
    h('div', { class: 'mb' }, body),
    foot.length ? h('div', { class: 'mf' }, ...foot) : null,
  );
  r.textContent = '';
  r.appendChild(m);
  r.classList.add('on');
  r.classList.toggle('dock', dock);
  current = { m, onClose, closable, dock };
  r.onmousedown = (e) => { if (e.target === r && closable) closeModal(); };
  return { el: m, close: closeModal, body: m.querySelector('.mb'), foot: m.querySelector('.mf') };
}

export function closeModal(silent) {
  const r = root();
  if (!current) { r.classList.remove('on'); return; }
  const c = current;
  current = null;
  r.classList.remove('on', 'dock');
  r.textContent = '';
  if (!silent && c.onClose) c.onClose();
}

export function modalOpen() { return !!current && !current.dock; }

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current && current.closable) { e.preventDefault(); closeModal(); }
});

export function toast(text, tone = '') {
  const t = h('div', { class: 'tst ' + tone, text });
  document.getElementById('toast').appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .4s'; t.style.opacity = '0'; }, 2600);
  setTimeout(() => t.remove(), 3100);
}
