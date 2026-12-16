import {
  state, loadConfig, loadMe, refreshCart, api, h, frag, avatar, money, badge, statusBadge,
  roleBadge, pageHeader, emptyState, signInPrompt, loadingBlock, errorBlock, toast, formModal,
  openModal, confirmDialog, navigate, productCard, playerCard, teamCard, isStaff, isAdmin, fmtDate,
  setCurrentUser, startSessionRefresh
} from './core.js';
import { getLang, setLang, nextLang, t } from './i18n.js';
import { initTheme } from './theme.js';
import { otpWidget } from './otp.js';
import { shopView, productView, cartView, ordersView } from './shop.js';
import { stadiumView } from './stadium.js';
import { playersView, playerView, teamsView, teamView } from './community.js';
import { profileView } from './profile.js';
import { adminView } from './admin.js';
import { mountAI, openAI } from './ai.js';
import { identityFor, roleIcon } from './role-design.js';

const routes = [
  [/^\/$/, homeView],
  [/^\/shop$/, shopView],
  [/^\/product\/(\d+)$/, productView],
  [/^\/cart$/, cartView],
  [/^\/orders$/, ordersView],
  [/^\/stadium$/, stadiumView],
  [/^\/players$/, playersView],
  [/^\/player\/(\d+)$/, playerView],
  [/^\/teams$/, teamsView],
  [/^\/team\/(\d+)$/, teamView],
  [/^\/profile$/, profileView],
  [/^\/admin$/, adminView],
  [/^\/login$/, loginView],
  [/^\/register$/, registerView],
  [/^\/forgot$/, forgotView],
  [/^\/reset$/, resetView]
];

const currentPath = () => (location.hash.slice(1) || '/').split('?')[0];

/* ------------------------------- Chrome ------------------------------- */

function navLink(label, href, path) {
  const active = href === '/' ? path === '/' : path.startsWith(href);
  return h('a', { class: `nav-link${active ? ' active' : ''}`, href: `#${href}` }, label);
}

function renderHeader() {
  const path = currentPath();
  const header = document.getElementById('site-header');
  header.replaceChildren(
    h('div', { class: 'header-inner' },
      h('a', { class: 'brand', href: '#/' },
        h('img', { src: '/icons/club-logo.png', alt: '', class: 'brand-mark' }),
        h('span', {}, 'Sunny ', h('b', {}, 'Sport'), ' Club')
      ),
      h('nav', { class: 'desktop-nav', 'aria-label': 'Main' },
        navLink('Home', '/', path),
        navLink('Shop', '/shop', path),
        navLink('Stadium', '/stadium', path),
        navLink('Players', '/players', path),
        navLink('Teams', '/teams', path)
      ),
      h('div', { class: 'header-actions' },
        h('button', {
          class: 'lang-btn', type: 'button', 'aria-label': 'Change language',
          onclick: () => setLang(nextLang())
        }, getLang() === 'km' ? 'EN' : 'ខ្មែរ'),
        h('a', { class: 'icon-link cart-link', href: '#/cart', 'aria-label': 'Shopping cart' },
          '🛒',
          state.cart?.count ? h('span', { class: 'cart-count' }, state.cart.count) : null
        ),
        state.me
          ? h('a', { class: 'user-chip', href: '#/profile' },
              avatar(state.me.avatar, state.me.displayName, 'sm'),
              roleIcon(identityFor(state.me), 'role-icon role-icon-sm'),
              h('span', { class: 'user-name' }, state.me.displayName)
            )
          : h('div', { class: 'auth-links' },
              h('a', { class: 'btn btn-ghost btn-sm', href: '#/login' }, 'Sign in'),
              h('a', { class: 'btn btn-primary btn-sm', href: '#/register' }, 'Join')
            )
      )
    )
  );
}

const bottomItems = [
  { href: '/', icon: '🏠', label: 'Home', match: (p) => p === '/' },
  { href: '/shop', icon: '🛍️', label: 'Shop', match: (p) => /^\/(shop|product|cart|orders)/.test(p) },
  { href: '/stadium', icon: '🏟️', label: 'Stadium', match: (p) => p.startsWith('/stadium') },
  { href: '/players', icon: '⚽', label: 'Community', match: (p) => /^\/(players|player|teams|team)/.test(p) },
  { href: '/profile', icon: '👤', label: 'Profile', match: (p) => /^\/(profile|admin|login|register|forgot|reset)/.test(p) }
];

function renderBottomNav() {
  const path = currentPath();
  const items = state.me && isStaff()
    ? [...bottomItems, { href: '/admin', icon: 'workspace', label: identityFor(state.me).navLabel, match: (current) => current.startsWith('/admin') }]
    : bottomItems;
  document.getElementById('bottom-nav').replaceChildren(
    ...items.map((item) => h('a', {
      class: `bottom-link${item.match(path) ? ' active' : ''}`,
      href: `#${item.href}`
    }, item.icon === 'workspace'
      ? roleIcon(identityFor(state.me), 'role-icon bottom-icon')
      : h('span', { class: 'bottom-icon', 'aria-hidden': 'true' }, item.icon),
    h('span', {}, item.label)))
  );
}

function renderFooter() {
  const groups = [
    ['Telegram', [
      ['@sao_makara168', 'https://t.me/sao_makara168'],
      ['@Oukdomm7', 'https://t.me/Oukdomm7'],
      ['016 212 268', 'tel:016212268'],
      ['096 685 3140', 'tel:0966853140']
    ]],
    ['Facebook', [
      ['Page 1', 'https://www.facebook.com/share/1AE11dg8JP/'],
      ['Page 2', 'https://www.facebook.com/share/1CWx9UajFf/'],
      ['Page 3', 'https://www.facebook.com/share/1FjDYJYyW9/']
    ]],
    ['TikTok', [
      ['@sunnysportclub', 'https://www.tiktok.com/@sunnysportclub?_r=1&_t=ZS-9CF6lz4MBca']
    ]]
  ];
  document.getElementById('site-footer').replaceChildren(
    h('div', { class: 'footer-inner' },
      h('div', { class: 'footer-brand' },
        h('img', { src: '/icons/club-logo.png', alt: '', class: 'footer-logo' }),
        h('strong', {}, 'Sunny Sport Club'),
        h('p', { class: 'muted small' }, 'Made by Sunny Sport Club')
      ),
      h('nav', { class: 'footer-links', 'aria-label': 'Footer' },
        h('a', { href: '#/shop' }, 'Shop'),
        h('a', { href: '#/stadium' }, 'Stadium'),
        h('a', { href: '#/players' }, 'Players'),
        h('a', { href: '#/teams' }, 'Teams')
      ),
      h('div', { class: 'footer-social' },
        h('h3', {}, 'Follow & contact'),
        h('div', { class: 'social-groups' }, ...groups.map(([label, links]) =>
          h('div', { class: 'social-group' },
            h('strong', {}, label),
            h('div', { class: 'social-links' }, ...links.map(([text, href]) =>
              h('a', { href, ...(href.startsWith('tel:') ? {} : { target: '_blank', rel: 'noopener noreferrer' }) }, text)
            ))
          )
        )),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: openTelegramQr }, '📱 Telegram QR')
      )
    ),
    h('p', { class: 'footer-copy muted small' }, t('© {year} Sunny Sport Club. Built with ☀ in Cambodia.', { year: new Date().getFullYear() }))
  );
}

function renderChrome() {
  renderHeader();
  renderBottomNav();
  renderFooter();
}

function openTelegramQr() {
  openModal({
    title: 'Telegram QR',
    content: h('div', { class: 'qr-grid' },
      qrCard('/assets/qr/telegram-oukdomm7.png', '@Oukdomm7'),
      qrCard('/assets/qr/telegram-sao-makara.png', '@sao_makara168')
    )
  });
}

const qrCard = (src, label) => h('figure', { class: 'qr-card' },
  h('img', { src, alt: `Telegram QR ${label}`, loading: 'lazy' }),
  h('figcaption', {}, label)
);

function showWelcome(user) {
  const identity = identityFor(user);
  const overlay = h('div', { class: 'welcome-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-live': 'polite' });
  const close = () => {
    if (!overlay.isConnected) return;
    overlay.classList.add('out');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => overlay.remove(), 300);
  };
  const onKey = (event) => { if (event.key === 'Escape') close(); };
  overlay.append(h('div', { class: 'welcome-card' },
    h('img', { src: '/icons/club-logo.png', alt: '', class: 'welcome-logo' }),
    h('div', { class: 'welcome-identity', style: { '--identity-accent': identity.accent } },
      roleIcon(identity), h('span', {}, identity.label)
    ),
    h('h2', {}, t('Welcome, {name}!', { name: user.displayName })),
    h('p', { class: 'muted' }, identity.welcome),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: close }, "Let's play")
  ));
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
  setTimeout(close, 5200);
}

/* -------------------------------- Router ------------------------------ */

let renderId = 0;

async function render() {
  const id = ++renderId;
  const raw = location.hash.slice(1) || '/';
  const [path, search = ''] = raw.split('?');
  const query = new URLSearchParams(search);
  let matched = null;
  for (const [pattern, view] of routes) {
    const m = path.match(pattern);
    if (m) { matched = { view, params: m.slice(1) }; break; }
  }
  if (!matched) matched = { view: notFoundView, params: [] };

  const main = document.getElementById('app');
  main.replaceChildren(loadingBlock());
  try {
    const node = await matched.view({ params: matched.params, query });
    if (id !== renderId) return;
    main.replaceChildren(node);
    main.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  } catch (err) {
    if (id !== renderId) return;
    main.replaceChildren(errorBlock(err));
  }
  renderChrome();
}

/* -------------------------------- Shared ------------------------------ */

const field = (label, control, help) => h('label', { class: 'field' },
  h('span', {}, label), control, help ? h('small', {}, help) : null);

const input = (name, attrs = {}) => h('input', { name, ...attrs });

function section(title, subtitle, link, content) {
  return h('section', { class: 'section' },
    h('div', { class: 'section-head' },
      h('div', {},
        h('h2', {}, title),
        subtitle ? h('p', { class: 'muted' }, subtitle) : null
      ),
      link ? h('a', { class: 'text-link', href: link.href.startsWith('#') ? link.href : `#${link.href}` }, link.label) : null
    ),
    content
  );
}

function quickTile(icon, title, text, href, onclick) {
  return h(href ? 'a' : 'button', {
    class: 'quick-tile', href: href ? (href.startsWith('#') ? href : `#${href}`) : undefined,
    onclick, type: href ? undefined : 'button'
  },
    h('span', { class: 'quick-icon', 'aria-hidden': 'true' }, icon),
    h('strong', {}, title),
    h('span', { class: 'muted small' }, text)
  );
}

/* --------------------------------- Views ------------------------------ */

async function homeView() {
  const [products, players, teams] = await Promise.all([
    api('/api/products').catch(() => ({ products: [] })),
    api('/api/players').catch(() => ({ players: [] })),
    api('/api/teams').catch(() => ({ teams: [] }))
  ]);
  const featured = products.products.slice(0, 4);
  const topPlayers = players.players.slice(0, 3);

  return frag(
    h('section', { class: 'hero' },
      h('div', { class: 'hero-sun', 'aria-hidden': 'true' }),
      h('div', { class: 'hero-copy' },
        h('p', { class: 'eyebrow' }, 'Sunny Sport Club · Play. Cheer. Belong.'),
        h('h1', {}, 'Your club.', h('br'), h('span', {}, 'Your pitch.'), h('br'), 'Your squad.'),
        h('p', { class: 'hero-sub' }, 'Book the stadium, shop the kit, meet the players and build your team - all in one place.'),
        h('div', { class: 'row wrap' },
          h('a', { class: 'btn btn-primary btn-lg', href: '#/stadium' }, 'Book a pitch'),
          h('a', { class: 'btn btn-ghost btn-lg', href: '#/shop' }, 'Shop the club')
        )
      ),
      h('img', { class: 'hero-crest', src: '/icons/logo.svg', alt: 'Sunny Sport Club crest' })
    ),
    h('section', { class: 'quick-grid' },
      quickTile('🛍️', 'Shop', 'Kit, balls and gear', '/shop'),
      quickTile('🏟️', 'Stadium', 'Book by the hour', '/stadium'),
      quickTile('⚽', 'Players', 'Meet the club squad', '/players'),
      quickTile('👥', 'Teams', 'Coach, leader, squad', '/teams'),
      quickTile('🤖', 'Sunny AI', 'Ask the club helper', null, () => openAI()),
      isStaff()
        ? quickTile('🛠️', 'Admin', 'Manage the club', '/admin')
        : quickTile('👤', 'Account', 'Profile and security', '/profile')
    ),
    featured.length
      ? section('Fresh from the shop', 'Official kit and match gear.', { href: '/shop', label: 'See all →' },
          h('div', { class: 'grid cards' }, ...featured.map(productCard)))
      : null,
    topPlayers.length
      ? section('Players at the club', 'Meet the Sunny Sport Club squad.', { href: '/players', label: 'All players →' },
          h('div', { class: 'grid cards' }, ...topPlayers.map(playerCard)))
      : null,
    teams.teams.length
      ? section('Teams at the club', 'Find a squad or start your own.', { href: '/teams', label: 'All teams →' },
          h('div', { class: 'grid cards' }, ...teams.teams.slice(0, 3).map(teamCard)))
      : null,
    h('section', { class: 'cta-banner' },
      h('div', {},
        h('h2', {}, 'Ready to play?'),
        h('p', { class: 'muted' }, 'Pick a date, grab a slot and bring your squad. Or ask Sunny AI anything about the club.')
      ),
      h('div', { class: 'row wrap' },
        h('a', { class: 'btn btn-primary', href: '#/stadium' }, 'Check availability'),
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => openAI() }, 'Ask Sunny AI')
      )
    )
  );
}

/* ------------------------------- Auth views --------------------------- */

function authShell(title, subtitle, form, footer) {
  return h('div', { class: 'auth-layout' },
    h('div', { class: 'auth-card card' },
      h('a', { class: 'auth-brand', href: '#/' }, '☀ Sunny Sport Club'),
      h('h1', {}, title),
      h('p', { class: 'muted' }, subtitle),
      form,
      footer ? h('p', { class: 'muted small auth-footer' }, footer) : null
    ),
    h('aside', { class: 'auth-aside' },
      h('div', { class: 'auth-sun', 'aria-hidden': 'true' }, '☀'),
      h('h2', {}, 'One club. Every side of the game.'),
      h('ul', { class: 'tick-list' },
        ...['Book a pitch in seconds', 'Shop official kit and gear', 'Meet players at the club', 'Build a team with a coach and leader', 'Recover your account safely'].map((item) => h('li', {}, item))
      )
    )
  );
}

function loginView() {
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Sign in');
  const form = h('form', { class: 'form' },
    field('Email, phone or username', input('emailOrUsername', { required: true, autocomplete: 'username', placeholder: 'fan, fan@sunny.club or +856...' })),
    field('Password', input('password', { type: 'password', required: true, autocomplete: 'current-password' })),
    error,
    submit
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Signing in…';
    const fd = new FormData(form);
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: { emailOrUsername: fd.get('emailOrUsername'), password: fd.get('password') }
      });
      setCurrentUser(data.user, { broadcast: true });
      await refreshCart();
      showWelcome(data.user);
      toast(t('Welcome back, {name}!', { name: data.user.displayName }), 'success');
      navigate('/');
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
      submit.textContent = 'Sign in';
    }
  });
  return authShell('Welcome back', 'Sign in to your Sunny account.',
    form,
    frag('New here? ', h('a', { class: 'text-link', href: '#/register' }, 'Create an account'),
      ' · ', h('a', { class: 'text-link', href: '#/forgot' }, 'Forgot password?')));
}

function registerView() {
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Create account');
  const form = h('form', { class: 'form' },
    field('Username', input('username', { required: true, minlength: 3, maxlength: 30, autocomplete: 'username', placeholder: 'sunnyfan' }), 'Letters, numbers, dots, dashes and underscores.'),
    field('Display name', input('displayName', { maxlength: 50, placeholder: 'How others see you (optional)' })),
    field('Email or phone', input('identifier', { required: true, autocomplete: 'email', placeholder: 'you@example.com or +8562012345678' }), 'Provide an email address or phone number, either one is fine.'),
    field('Password', input('password', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }), 'At least 8 characters.'),
    error,
    submit
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Creating…';
    const fd = new FormData(form);
    try {
      const data = await api('/api/auth/register', {
        method: 'POST',
        body: {
          username: fd.get('username'),
          displayName: fd.get('displayName'),
          email: String(fd.get('identifier')).includes('@') ? fd.get('identifier') : undefined,
          phone: String(fd.get('identifier')).startsWith('+') ? fd.get('identifier') : undefined,
          password: fd.get('password')
        }
      });
      setCurrentUser(data.user, { broadcast: true });
      await refreshCart();
      showWelcome(data.user);
      toast('Welcome to Sunny Sport Club! ☀', 'success');
      navigate('/');
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
      submit.textContent = 'Create account';
    }
  });
  return authShell('Join the club', 'Create a free account in a few seconds.', form,
    frag('Already a member? ', h('a', { class: 'text-link', href: '#/login' }, 'Sign in')));
}

function forgotView() {
  const error = h('p', { class: 'form-error', role: 'alert' });
  const result = h('div', { class: 'notice', hidden: true });
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Continue recovery');
  const form = h('form', { class: 'form' },
    field('Email or phone', input('identifier', { required: true, autocomplete: 'email', placeholder: 'you@example.com or +8562012345678' })),
    error,
    submit,
    result
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    const fd = new FormData(form);
    try {
      const identifier = String(fd.get('identifier') || '').trim();
      const data = await api('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: identifier.includes('@') ? identifier : undefined, phone: identifier.startsWith('+') ? identifier : undefined, identifier }
      });
      if (data.recoveryMethod === 'phone') {
        form.hidden = true;
        result.hidden = false;
        result.replaceChildren(
          h('strong', {}, 'Phone recovery'),
          h('p', {}, data.message),
          otpWidget({
            purpose: 'recovery',
            withPassword: true,
            initialPhone: data.phone,
            initialNotice: data.message,
            initialDevCode: data.devCode,
            title: 'Enter the SMS code and choose a new password',
            onVerified: () => {
              toast(t('Password updated. Please sign in.'), 'success');
              navigate('/login');
            }
          })
        );
      } else {
        result.hidden = false;
        result.replaceChildren(
          h('strong', {}, 'Check your recovery details.'),
          h('p', {}, data.message),
          data.resetToken
            ? frag(
                h('p', { class: 'small' }, 'Local demo mode: the link is shown here instead of being emailed.'),
                h('a', { class: 'btn btn-ghost btn-sm', href: `#/reset?token=${encodeURIComponent(data.resetToken)}` }, 'Open recovery link')
              )
            : null
        );
      }
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
    }
  });
  return authShell('Recover account', 'Use your email for a reset link or your phone for an SMS code.',
    frag(form, result),
    frag('Remembered it? ', h('a', { class: 'text-link', href: '#/login' }, 'Back to sign in')));
}

function resetView(ctx) {
  const token = ctx.query.get('token') || '';
  if (!token) {
    return h('div', { class: 'card center-card' },
      h('div', { class: 'empty-icon' }, '🔗'),
      h('h3', {}, 'Recovery link missing'),
      h('p', { class: 'muted' }, 'Open the link from your recovery message, or request a new one.'),
      h('a', { class: 'btn btn-primary', href: '#/forgot' }, 'Request a new link')
    );
  }
  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Set new password');
  const form = h('form', { class: 'form' },
    field('New password', input('password', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })),
    field('Confirm password', input('confirm', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })),
    error,
    submit
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    const fd = new FormData(form);
    if (fd.get('password') !== fd.get('confirm')) {
      error.textContent = 'The passwords do not match.';
      return;
    }
    submit.disabled = true;
    try {
      await api('/api/auth/reset-password', { method: 'POST', body: { token, password: fd.get('password') } });
      toast('Password updated. Please sign in.', 'success');
      navigate('/login');
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
    }
  });
  return authShell('Choose a new password', 'Your recovery link is valid for 30 minutes.', form,
    frag('Need a new link? ', h('a', { class: 'text-link', href: '#/forgot' }, 'Request one')));
}

function notFoundView() {
  return h('div', { class: 'card center-card' },
    emptyState('🧭', 'Page not found', 'The page you were looking for is not here.', h('a', { class: 'btn btn-primary', href: '#/' }, 'Back home'))
  );
}

/* --------------------------------- Boot ------------------------------- */

async function boot() {
  initTheme();
  const applyStaticTranslations = () => {
    const skip = document.querySelector('.skip-link');
    if (skip) skip.textContent = t('Skip to content');
    const bottomNav = document.getElementById('bottom-nav');
    if (bottomNav) bottomNav.setAttribute('aria-label', t('Main navigation'));
  };
  await loadConfig();
  await loadMe();
  await refreshCart();
  applyStaticTranslations();
  renderChrome();
  mountAI();
  window.addEventListener('hashchange', render);
  window.addEventListener('sunny:chrome', renderChrome);
  window.addEventListener('sunny:reload', render);
  window.addEventListener('sunny:lang', () => { applyStaticTranslations(); renderChrome(); render(); });
  window.addEventListener('sunny:identity-change', renderChrome);
  startSessionRefresh();
  await render();
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    const register = () => navigator.serviceWorker.register('/sw.js').catch(() => {});
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }
}

boot();
