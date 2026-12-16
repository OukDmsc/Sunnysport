import { translateText, t } from './i18n.js';
import { applyAccountTheme } from './theme.js';
import { identityFor, roleIcon, ROLE_IDENTITIES } from './role-design.js';

export const state = {
  me: null,
  config: { clubName: 'Sunny Sport Club', currency: 'USD', aiMode: 'local' },
  cart: null
};

const SESSION_REFRESH_MS = 30_000;
let refreshInFlight = null;
const sessionChannel = typeof BroadcastChannel === 'function'
  ? new BroadcastChannel('sunny-session')
  : null;

function identityChanged(previous, next) {
  return previous?.id !== next?.id
    || previous?.role !== next?.role
    || previous?.membership?.id !== next?.membership?.id
    || previous?.status !== next?.status;
}

function setCurrentUser(user, { broadcast = false, notify = true } = {}) {
  const previous = state.me;
  state.me = user || null;
  applyAccountTheme(state.me);
  const changed = identityChanged(previous, state.me);
  if (changed && notify) window.dispatchEvent(new Event('sunny:identity-change'));
  if (broadcast) broadcastSessionRefresh();
  return changed;
}

export function broadcastSessionRefresh() {
  sessionChannel?.postMessage({ type: 'refresh-session' });
}

async function refreshSession() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const previous = state.me;
    try {
      const { user } = await api('/api/auth/me');
      const changed = setCurrentUser(user, { notify: false });
      if (changed) {
        window.dispatchEvent(new Event('sunny:identity-change'));
        window.dispatchEvent(new Event('sunny:reload'));
      }
    } catch (error) {
      if (error.status === 401 && previous) {
        setCurrentUser(null, { notify: false });
        window.dispatchEvent(new Event('sunny:identity-change'));
        window.dispatchEvent(new Event('sunny:reload'));
      }
    }
  })().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

export function startSessionRefresh() {
  const refreshIfVisible = () => {
    if (document.visibilityState === 'visible' && state.me) void refreshSession();
  };
  window.addEventListener('focus', refreshIfVisible);
  document.addEventListener('visibilitychange', refreshIfVisible);
  sessionChannel?.addEventListener('message', (event) => {
    if (event.data?.type === 'refresh-session') void refreshSession();
  });
  window.setInterval(refreshIfVisible, SESSION_REFRESH_MS);
}

export const navigate = (path) => { location.hash = '#' + path; };

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function loadConfig() {
  try { state.config = { ...state.config, ...(await api('/api/config')) }; } catch { /* offline shell */ }
  return state.config;
}

export async function loadMe() {
  try { setCurrentUser((await api('/api/auth/me')).user, { notify: false }); }
  catch { setCurrentUser(null, { notify: false }); }
  return state.me;
}

export { setCurrentUser };

export async function refreshCart() {
  if (!state.me) { state.cart = null; return null; }
  try { state.cart = await api('/api/cart'); } catch { state.cart = null; }
  return state.cart;
}

export const isStaff = (user = state.me) => !!user && ['staff', 'admin', 'owner', 'dev'].includes(user.role);
export const isAdmin = (user = state.me) => !!user && ['admin', 'owner', 'dev'].includes(user.role);
export const canManageAccounts = (user = state.me) => !!user && ['admin', 'owner'].includes(user.role);
export const canViewAccounts = (user = state.me) => !!user && ['admin', 'owner', 'dev'].includes(user.role);

/* ------------------------------- DOM ------------------------------- */

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(translateText(String(child))));
  }
}

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'html') el.innerHTML = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) el.value = value;
    else if (key === 'placeholder' || key === 'aria-label') el.setAttribute(key, translateText(String(value)));
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  append(el, children);
  return el;
}

export const frag = (...children) => {
  const f = document.createDocumentFragment();
  append(f, children);
  return f;
};

/* ------------------------------ Format ----------------------------- */

export function money(cents) {
  const amount = (Number(cents) || 0) / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: state.config.currency || 'USD',
      maximumFractionDigits: 2
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${state.config.currency || ''}`.trim();
  }
}

export const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
export const fmtDateTime = (iso) => iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
export const hourLabel = (hour) => `${hour % 12 || 12}:00 ${hour < 12 || hour === 24 ? 'AM' : 'PM'}`;

export function isoDate(date = new Date()) {
  const d = new Date(date);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

export function timeAgo(iso) {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return t('just now');
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return t('{n}m ago', { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('{n}h ago', { n: hours });
  const days = Math.round(hours / 24);
  if (days < 30) return t('{n}d ago', { n: days });
  return fmtDate(iso);
}

export const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || '?';

export function avatar(value, name = '', size = 'md') {
  const src = value || '';
  const cls = `avatar avatar-${size}`;
  const localImage = /^(?:\/)?(?:assets|icons)\/[\w./-]+\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(src)
    && !src.split('/').includes('..');
  if (/^https?:\/\//i.test(src) || src.startsWith('data:image/') || localImage) {
    return h('img', { class: cls, src, alt: name || 'Avatar', loading: 'lazy' });
  }
  return h('span', { class: cls, title: name || '' }, src || initials(name));
}

/* ------------------------------ Feedback --------------------------- */

export function toast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = h('div', { class: `toast toast-${type}` }, message);
  root.append(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 250);
  }, 3600);
}

export function openModal({ title, content, actions = [], wide = false, onClose }) {
  const root = document.getElementById('modal-root');
  let closed = false;
  const overlay = h('div', { class: 'modal-overlay' });
  const box = h('div', { class: `modal${wide ? ' modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('modal-open');
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  box.append(
    h('div', { class: 'modal-head' },
      h('h3', {}, title),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: close }, '✕')
    ),
    h('div', { class: 'modal-body' }, content),
    actions.length
      ? h('div', { class: 'modal-actions' }, ...actions.map((a) => h('button', {
          type: 'button',
          class: `btn ${a.class || 'btn-primary'}`,
          onclick: () => a.onClick?.(close)
        }, a.label)))
      : null
  );
  overlay.append(box);
  root.append(overlay);
  document.body.classList.add('modal-open');
  return { close, el: box, overlay };
}

export function confirmDialog(message, { title = 'Are you sure?', confirmLabel = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; resolve(value); } };
    openModal({
      title,
      content: h('p', { class: 'muted' }, message),
      onClose: () => finish(false),
      actions: [
        { label: 'Cancel', class: 'btn-ghost', onClick: (close) => { finish(false); close(); } },
        { label: confirmLabel, class: danger ? 'btn-danger' : 'btn-primary', onClick: (close) => { finish(true); close(); } }
      ]
    });
  });
}

function fieldControl(f) {
  if (f.type === 'custom') return f.content;
  const id = `field-${f.name}-${Math.random().toString(36).slice(2, 7)}`;
  if (f.type === 'checkbox') {
    return h('label', { class: 'check' },
      h('input', { type: 'checkbox', name: f.name, checked: !!f.value }),
      h('span', {}, f.label)
    );
  }
  let control;
  if (f.type === 'textarea') {
    control = h('textarea', { id, name: f.name, rows: f.rows || 3, placeholder: f.placeholder || '', required: !!f.required }, f.value ?? '');
  } else if (f.type === 'select') {
    control = h('select', { id, name: f.name, required: !!f.required },
      ...(f.options || []).map((o) => {
        const value = Array.isArray(o) ? o[0] : o;
        const label = Array.isArray(o) ? o[1] : o;
        return h('option', { value, selected: String(f.value ?? '') === String(value) }, label);
      })
    );
  } else if (f.type === 'file') {
    control = h('input', {
      id, name: f.name, type: 'file', accept: f.accept || '', required: !!f.required,
      multiple: !!f.multiple, capture: f.capture, onchange: f.onchange
    });
  } else {
    control = h('input', {
      id, name: f.name, type: f.type || 'text', value: f.value ?? '',
      placeholder: f.placeholder || '', required: !!f.required,
      min: f.min, max: f.max, step: f.step, autocomplete: f.autocomplete || 'off',
      oninput: f.oninput
    });
  }
  return h('label', { class: 'field', for: id },
    h('span', {}, f.label),
    control,
    f.help ? h('small', {}, f.help) : null
  );
}

export function formModal({ title, fields, submitLabel = 'Save', onSubmit, wide = false, note }) {
  const errorBox = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, submitLabel);
  const form = h('form', { class: 'form' },
    ...fields.map(fieldControl),
    note ? h('p', { class: 'muted small' }, note) : null,
    errorBox,
    h('div', { class: 'modal-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => dialog.close() }, 'Cancel'),
      submit
    )
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorBox.textContent = '';
    const fd = new FormData(form);
    const values = {};
    for (const f of fields) {
      if (f.type === 'custom') continue;
      let value = fd.get(f.name);
      if (f.type === 'number') value = value === '' ? null : Number(value);
      if (f.type === 'checkbox') value = fd.get(f.name) === 'on';
      if (typeof value === 'string' && f.type !== 'password') value = value.trim();
      values[f.name] = value;
    }
    submit.disabled = true;
    try {
      await onSubmit(values);
      dialog.close();
    } catch (err) {
      errorBox.textContent = err.message;
      submit.disabled = false;
    }
  });
  const dialog = openModal({ title, content: form, wide });
  return dialog;
}

/* ------------------------------- Bits ------------------------------ */

export function badge(label, tone = '') {
  return h('span', { class: `badge${tone ? ` badge-${tone}` : ''}` }, label);
}

const STATUS_TONES = {
  pending: 'amber', confirmed: 'blue', paid: 'blue', shipped: 'purple',
  completed: 'green', cancelled: 'red', active: 'green', blocked: 'red',
  approved: 'green', rejected: 'red'
};

export const statusBadge = (status) => badge(t(status), STATUS_TONES[status] || '');

export const roleBadge = (role) => badge(
  h('span', { class: 'identity-badge-content' },
    roleIcon(ROLE_IDENTITIES[role] || ROLE_IDENTITIES.user),
    h('span', {}, ROLE_IDENTITIES[role]?.label || ROLE_IDENTITIES.user.label)
  ),
  `role-${role}`
);

export const accountIdentityBadge = (user) => {
  const identity = identityFor(user);
  return badge(h('span', { class: 'identity-badge-content' },
    roleIcon(identity), h('span', {}, identity.label)
  ), `${identity.group}-${identity.key}`);
};

export function pageHeader(title, subtitle, ...actions) {
  return h('header', { class: 'page-head' },
    h('div', {},
      h('h1', {}, title),
      subtitle ? h('p', { class: 'muted' }, subtitle) : null
    ),
    actions.length ? h('div', { class: 'page-actions' }, ...actions) : null
  );
}

export function emptyState(icon, title, text, action) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-icon', 'aria-hidden': 'true' }, icon),
    h('h3', {}, title),
    text ? h('p', { class: 'muted' }, text) : null,
    action || null
  );
}

export function signInPrompt(message = 'Sign in to continue.') {
  return h('div', { class: 'card center-card' },
    h('div', { class: 'empty-icon' }, '🔐'),
    h('h3', {}, message),
    h('p', { class: 'muted' }, 'Create a free account to shop, book pitches and join the community.'),
    h('div', { class: 'row center' },
      h('a', { class: 'btn btn-primary', href: '#/login' }, 'Sign in'),
      h('a', { class: 'btn btn-ghost', href: '#/register' }, 'Create account')
    )
  );
}

export const loadingBlock = (label = 'Loading…') => h('div', { class: 'loading' }, label);

export function errorBlock(err) {
  return h('div', { class: 'card center-card' },
    h('div', { class: 'empty-icon' }, '😕'),
    h('h3', {}, 'Something went wrong'),
    h('p', { class: 'muted' }, err?.message || String(err)),
    h('button', { class: 'btn btn-ghost', onclick: () => location.reload() }, 'Try again')
  );
}

export function productCard(product) {
  return h('a', { class: 'card product-card', href: `#/product/${product.id}` },
    h('div', { class: 'product-media' }, imageOrFallback(product.image, '🛍️', 'product-photo')),
    h('div', { class: 'product-body' },
      h('div', { class: 'row between' }, badge(product.category), h('strong', {}, money(product.priceCents))),
      h('h3', {}, product.name),
      h('p', { class: 'muted small clamp-2' }, product.description || ''),
      product.stock > 0 ? h('span', { class: 'stock-note' }, t('{count} in stock', { count: product.stock })) : badge('Out of stock', 'red')
    )
  );
}

export function imageOrFallback(value, fallback, className = 'media-photo') {
  const source = String(value || '');
  const localImage = /^(?:\/)?(?:assets|icons)\/[\w./-]+\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(source)
    && !source.split('/').includes('..');
  if (/^https?:\/\//i.test(source) || source.startsWith('data:image/') || localImage) {
    const image = h('img', { class: className, src: source, alt: '', loading: 'lazy' });
    image.addEventListener('error', () => image.replaceWith(h('span', { class: 'media-fallback' }, fallback)));
    return image;
  }
  return h('span', { class: 'media-fallback' }, source || fallback);
}

export function playerCard(player) {
  return h('a', { class: 'card player-card', href: `#/player/${player.id}` },
    h('div', { class: 'player-media' }, player.photo || '⚽'),
    h('div', { class: 'player-body' },
      h('div', { class: 'row between' },
        h('h3', {}, player.name),
        player.number !== null && player.number !== undefined ? h('span', { class: 'shirt-number' }, `#${player.number}`) : null
      ),
      h('p', { class: 'muted small' }, [player.position, player.club].filter(Boolean).join(' · ') || 'Football player')
    )
  );
}

export function teamCard(team) {
  return h('a', { class: 'card team-card', href: `#/team/${team.id}` },
    h('div', { class: 'team-logo' }, team.logo || '⚽'),
    h('div', { class: 'team-body' },
      h('h3', {}, team.name),
      h('p', { class: 'muted small' }, [team.city, t('{count} members', { count: team.memberCount })].filter(Boolean).join(' · ')),
      h('div', { class: 'row small muted' },
        team.leaderName ? h('span', {}, `👑 ${team.leaderName}`) : null,
        team.coachName ? h('span', {}, `📋 ${team.coachName}`) : null
      )
    )
  );
}

export const refreshChrome = () => window.dispatchEvent(new Event('sunny:chrome'));
export const reloadView = () => window.dispatchEvent(new Event('sunny:reload'));
