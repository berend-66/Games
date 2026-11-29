// Tiny DOM helpers shared by the HUD and sheets.
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

// Small inline SVG icons (no asset files).
const ICONS = {
  oil: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 1C8 1 3 7 3 10a5 5 0 0 0 10 0C13 7 8 1 8 1z" fill="#ffb648"/></svg>',
  find: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 1l2 5h5l-4 3 2 6-5-4-5 4 2-6-4-3h5z" fill="#cfd6ff"/></svg>',
  cap: '<svg viewBox="0 0 16 16" width="14" height="14"><rect x="4" y="3" width="8" height="11" rx="2" fill="none" stroke="#ffb648" stroke-width="1.6"/><path d="M8 6v5M5.5 8.5h5" stroke="#ffb648" stroke-width="1.6"/></svg>',
  reveal: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M1 8s3-5 7-5 7 5 7 5-3 5-7 5-7-5-7-5z" fill="none" stroke="#e9e4d4" stroke-width="1.4"/><circle cx="8" cy="8" r="2.2" fill="#e9e4d4"/></svg>',
  weaken: '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M3 14c0-6 2-9 5-9s5 3 5 9z" fill="#9aa3b8"/><path d="M6 6l2 3-2 2 2 3" stroke="#0e1424" stroke-width="1.2" fill="none"/></svg>',
  mercy: '<svg viewBox="0 0 16 16" width="14" height="14"><circle cx="8" cy="8" r="3" fill="#d8ff9a"/><circle cx="8" cy="8" r="6" fill="#d8ff9a" opacity=".25"/></svg>',
  risk: '<svg viewBox="0 0 16 16" width="14" height="14"><rect x="2" y="2" width="12" height="12" rx="3" fill="none" stroke="#e9e4d4" stroke-width="1.4"/><circle cx="5.5" cy="5.5" r="1.3" fill="#e9e4d4"/><circle cx="10.5" cy="10.5" r="1.3" fill="#e9e4d4"/><circle cx="8" cy="8" r="1.3" fill="#e9e4d4"/></svg>',
  R: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 20c2-8 5-12 9-13l1-3 2 3 3 1-3 2c-1 4-5 8-12 10z" fill="#e9e4d4"/></svg>',
  L: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M6 22V9c0-4 3-7 6-7s6 3 6 7v13z" fill="#ff8a7a"/><path d="M2 12l4-2M22 12l-4-2" stroke="#ff8a7a" stroke-width="2"/></svg>',
  W: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M6 22V9c0-4 3-7 6-7s6 3 6 7v13z" fill="#8fe0a8" opacity=".5"/><path d="M12 3l-2 6 3 3-2 5 2 4" stroke="#0e1424" stroke-width="2" fill="none"/></svg>',
  '?': '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="9" fill="none" stroke="#9aa3b8" stroke-width="1.6"/><text x="12" y="16.5" text-anchor="middle" font-size="12" fill="#9aa3b8" font-family="Georgia">?</text></svg>',
  sound: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8c1.5 1.2 1.5 6.8 0 8M18.5 5.5c3 2.5 3 10.5 0 13" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>',
  mute: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="1.8"/></svg>',
  book: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14" stroke="currentColor" stroke-width="1.6" fill="none"/></svg>',
  help: '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5V14" stroke="currentColor" stroke-width="1.6" fill="none"/><circle cx="12" cy="17" r="1" fill="currentColor"/></svg>',
};
export function icon(name) { const s = h('span', { class: 'ic', 'aria-hidden': 'true' }); s.innerHTML = ICONS[name] || ''; return s; }
