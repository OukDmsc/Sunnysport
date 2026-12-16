const KEY = 'sunny_accent';
const BG_KEY = 'sunny_workspace_bg';

export const PRESETS = ['#d9a441', '#1f9d55', '#2563eb', '#d64545', '#7c3aed', '#0d9488'];
export const WORKSPACE_PRESETS = ['#fcf8f0', '#ffffff', '#fbf0d9', '#fbeeee', '#eef7f0', '#eef3fb', '#2a0b0b', '#161616'];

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

export function luminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 1;
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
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

export function currentWorkspace() {
  try { return localStorage.getItem(BG_KEY) || '#fcf8f0'; } catch { return '#fcf8f0'; }
}

export function applyWorkspace(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  document.documentElement.style.setProperty('--workspace-bg', hex);
  if (document.body) document.body.dataset.workspace = luminance(hex) < 0.35 ? 'dark' : 'light';
  try { localStorage.setItem(BG_KEY, hex); } catch { /* ignore */ }
}

export function resetWorkspace() {
  document.documentElement.style.removeProperty('--workspace-bg');
  if (document.body) document.body.dataset.workspace = 'light';
  try { localStorage.removeItem(BG_KEY); } catch { /* ignore */ }
}

export function applyAccountTheme(user) {
  if (!document.body) return;
  const role = ['dev', 'owner', 'admin', 'staff', 'user'].includes(user?.role) ? user.role : 'user';
  const membership = ['bronze', 'silver', 'gold', 'diamond'].includes(user?.membership?.id) ? user.membership.id : 'standard';
  document.body.dataset.accountRole = role;
  document.body.dataset.membership = membership;

  const roleAccents = {
    dev: '#087c91', owner: '#987000', admin: '#2563eb', staff: '#16803f', user: '#d9a441'
  };
  const membershipAccents = {
    standard: '#d9a441', bronze: '#8c4f30', silver: '#5d7084', gold: '#987000', diamond: '#087c91'
  };
  const accent = membershipAccents[membership] || roleAccents[role] || roleAccents.user;
  const root = document.documentElement;
  root.style.setProperty('--account-accent', accent);
  root.style.setProperty('--account-accent-soft', mix(accent, '#ffffff', 0.88));
}

export function initTheme() {
  try {
    const savedAccent = localStorage.getItem(KEY);
    if (savedAccent) applyAccent(savedAccent);
    const savedBg = localStorage.getItem(BG_KEY);
    if (savedBg) applyWorkspace(savedBg);
    else if (document.body) document.body.dataset.workspace = 'light';
  } catch { /* ignore */ }
}
