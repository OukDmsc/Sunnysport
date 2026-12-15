const KEY = 'sunny_accent';

export const PRESETS = ['#d9a441', '#1f9d55', '#2563eb', '#d64545', '#7c3aed', '#0d9488'];

const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

const toHex = ({ r, g, b }) => `#${[r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('')}`;

export function mix(hex, target, amount) {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  if (!a || !b) return hex;
  const w = Math.max(0, Math.min(1, amount));
  return toHex({
    r: a.r * (1 - w) + b.r * w,
    g: a.g * (1 - w) + b.g * w,
    b: a.b * (1 - w) + b.b * w
  });
}

export function currentAccent() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved;
  } catch { /* ignore */ }
  return getComputedStyle(document.documentElement).getPropertyValue('--sun').trim() || '#d9a441';
}

export function applyAccent(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  const root = document.documentElement;
  root.style.setProperty('--sun', hex);
  root.style.setProperty('--sun-2', mix(hex, '#ffffff', 0.45));
  root.style.setProperty('--sun-soft', mix(hex, '#ffffff', 0.86));
  try { localStorage.setItem(KEY, hex); } catch { /* ignore */ }
}

export function resetAccent() {
  const root = document.documentElement;
  for (const prop of ['--sun', '--sun-2', '--sun-soft']) root.style.removeProperty(prop);
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

export function initTheme() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) applyAccent(saved);
  } catch { /* ignore */ }
}
