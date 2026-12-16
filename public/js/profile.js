import {
  state, api, h, frag, avatar, badge, roleBadge, pageHeader, signInPrompt, toast,
  navigate, refreshChrome, reloadView, fmtDate, isStaff, loadMe
} from './core.js';
import { t } from './i18n.js';
import { otpWidget } from './otp.js';
import {
  applyAccent, resetAccent, currentAccent, PRESETS,
  applyWorkspace, resetWorkspace, currentWorkspace, WORKSPACE_PRESETS
} from './theme.js';

const field = (label, control, help) => h('label', { class: 'field' },
  h('span', {}, label), control, help ? h('small', {}, help) : null);

function socialUrl(platform, handle) {
  const clean = String(handle || '').trim().replace(/^@/, '');
  if (!clean) return null;
  if (/^https?:\/\//i.test(clean)) return clean;
  if (platform === 'facebook') return `https://facebook.com/${encodeURIComponent(clean)}`;
  if (platform === 'tiktok') return `https://tiktok.com/@${encodeURIComponent(clean)}`;
  if (platform === 'telegram') return `https://t.me/${encodeURIComponent(clean)}`;
  return null;
}

async function readImage(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file); } catch { /* fall through for mobile browsers */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be opened.')); };
    image.src = url;
  });
}

async function compressProfilePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG or WebP image.');
  }
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose an image smaller than 12 MB.');

  const image = await readImage(file);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new Error('This image could not be opened.');
  const scale = Math.min(1, 640 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Photo processing is not supported by this browser.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close?.();

  let blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) throw new Error('This image could not be processed.');
  if (blob.size > 450_000) blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.62));
  if (!blob || blob.size > 500_000) throw new Error('Choose a simpler or smaller photo.');

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('This image could not be read.'));
    reader.readAsDataURL(blob);
  });
}

export async function profileView() {
  if (!state.me) return signInPrompt('Sign in to manage your profile.');
  await loadMe();
  if (!state.me) return signInPrompt('Sign in to manage your profile.');
  const me = state.me;
  const [myTeams, membershipTiers] = await Promise.all([
    api('/api/teams').then((d) => d.myTeams || []).catch(() => []),
    api('/api/config').then((d) => d.membershipTiers || []).catch(() => [])
  ]);

  const logout = async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* already signed out */ }
    state.me = null;
    state.cart = null;
    refreshChrome();
    toast('Signed out');
    navigate('/');
  };

  let uploadedAvatar = null;
  let removeAvatar = false;
  const avatarPreview = h('div', { class: 'avatar-upload-preview' }, avatar(me.avatar, me.displayName, 'lg'));
  const avatarInput = h('input', {
    type: 'file', name: 'avatarFile', accept: 'image/jpeg,image/png,image/webp', capture: 'environment',
    onchange: async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      try {
        uploadedAvatar = await compressProfilePhoto(file);
        removeAvatar = false;
        avatarUrlInput.value = '';
        avatarPreview.replaceChildren(avatar(uploadedAvatar, me.displayName, 'lg'));
      } catch (err) {
        event.target.value = '';
        toast(err.message, 'error');
      }
    }
  });
  const avatarUrlInput = h('input', {
    name: 'avatar', maxlength: 500,
    value: me.avatar?.startsWith('data:image/') ? '' : me.avatar,
    placeholder: 'Emoji or image URL',
    oninput: (event) => {
      uploadedAvatar = null;
      removeAvatar = false;
      avatarPreview.replaceChildren(avatar(event.target.value || me.avatar, me.displayName, 'lg'));
    }
  });
  const profileForm = h('form', { class: 'form' },
    field('Display name', h('input', { name: 'displayName', required: true, maxlength: 50, value: me.displayName })),
    h('div', { class: 'avatar-upload-row' },
      avatarPreview,
      h('div', { class: 'avatar-upload-controls' },
        field('Upload profile photo', avatarInput, 'JPEG, PNG or WebP. Images are resized before upload.'),
        field('Or use an emoji or image URL', avatarUrlInput),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => {
          uploadedAvatar = null;
          removeAvatar = true;
          avatarInput.value = '';
          avatarUrlInput.value = '';
          avatarPreview.replaceChildren(avatar('', me.displayName, 'lg'));
        } }, 'Remove photo')
      )
    ),
    field('Favourite club', h('input', { name: 'favoriteClub', maxlength: 80, value: me.favoriteClub, placeholder: 'Sunny FC' })),
    field('Bio', h('textarea', { name: 'bio', rows: 3, maxlength: 300, placeholder: 'Tell the club about yourself…' }, me.bio)),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save profile')
  );
  profileForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fd = new FormData(profileForm);
    try {
      const data = await api('/api/me', {
        method: 'PATCH',
        body: {
          displayName: fd.get('displayName'),
          avatar: uploadedAvatar || (removeAvatar ? '' : (fd.get('avatar') || me.avatar)),
          favoriteClub: fd.get('favoriteClub'), bio: fd.get('bio')
        }
      });
      state.me = data.user;
      refreshChrome();
      toast('Profile updated', 'success');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  });

  const socialForm = h('form', { class: 'form' },
    field('Facebook', h('input', { name: 'facebook', maxlength: 100, value: me.social.facebook, placeholder: 'username or profile URL' })),
    field('TikTok', h('input', { name: 'tiktok', maxlength: 100, value: me.social.tiktok, placeholder: '@username' })),
    field('Telegram', h('input', { name: 'telegram', maxlength: 100, value: me.social.telegram, placeholder: '@username' })),
    h('p', { class: 'muted small' }, 'Real "sign in with Facebook/TikTok" needs developer app credentials. These links connect your public profiles now and are ready for OAuth later.'),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save social links')
  );
  socialForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fd = new FormData(socialForm);
    try {
      const data = await api('/api/me', {
        method: 'PATCH',
        body: { facebook: fd.get('facebook'), tiktok: fd.get('tiktok'), telegram: fd.get('telegram') }
      });
      state.me = data.user;
      toast('Social links saved', 'success');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  });

  const passwordForm = h('form', { class: 'form' },
    field('Current password', h('input', { name: 'currentPassword', type: 'password', required: true, autocomplete: 'current-password' })),
    field('New password', h('input', { name: 'newPassword', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })),
    field('Confirm new password', h('input', { name: 'confirm', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })),
    h('p', { class: 'muted small' }, t('Recovery email: {email}. You can also reset a forgotten password from the sign-in page.', { email: me.email })),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Change password')
  );
  passwordForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fd = new FormData(passwordForm);
    if (fd.get('newPassword') !== fd.get('confirm')) { toast('New passwords do not match', 'error'); return; }
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') }
      });
      passwordForm.reset();
      toast('Password changed', 'success');
    } catch (err) { toast(err.message, 'error'); }
  });

  const socials = [
    ['Facebook', 'f', socialUrl('facebook', me.social.facebook)],
    ['TikTok', '♪', socialUrl('tiktok', me.social.tiktok)],
    ['Telegram', '✈', socialUrl('telegram', me.social.telegram)]
  ];
  const currentTierId = me.membership?.id || null;
  const membershipTone = { bronze: 'bronze', silver: 'silver', gold: 'gold', diamond: 'diamond' };
  const tierCards = membershipTiers.map((tier) => {
    const current = tier.id === currentTierId;
    return h('article', { class: `membership-tier tier-${tier.id}${current ? ' is-current' : ''}` },
      h('div', { class: 'row between' },
        h('span', { class: 'membership-icon', 'aria-hidden': 'true' }, tier.icon),
        current ? badge('Current tier', membershipTone[tier.id]) : null
      ),
      h('h3', {}, tier.name),
      h('p', { class: 'muted small' }, tier.memberType),
      h('strong', { class: 'membership-discount' }, `${tier.discountPercent}%`),
      h('span', { class: 'muted small' }, 'off shop orders and pitch bookings')
    );
  });

  return frag(
    pageHeader('My profile', 'Your account, social links and security.'),
    h('section', { class: 'card profile-hero' },
      avatar(me.avatar, me.displayName, 'xl'),
      h('div', { class: 'profile-hero-info' },
        h('div', { class: 'row wrap' },
          h('h1', {}, me.displayName),
          roleBadge(me.role),
          me.status !== 'active' ? badge(me.status, 'red') : null,
          me.membership ? badge(`${me.membership.icon || ''} ${me.membership.name} · ${me.membership.discountPercent}% discount`, me.membership.id) : badge('Standard · no discount', 'grey')
        ),
        h('p', { class: 'muted' }, `@${me.username} · ${me.email}`),
        h('p', { class: 'muted small' }, `${t('Member since {date}', { date: fmtDate(me.createdAt) })}${me.favoriteClub ? ` · ${t('Supports {club}', { club: me.favoriteClub })}` : ''}`),
        me.bio ? h('p', {}, me.bio) : null
      ),
      h('div', { class: 'row wrap' },
        isStaff() ? h('a', { class: 'btn btn-ghost', href: '#/admin' }, '🛠️ Admin panel') : null,
        h('button', { class: 'btn btn-danger', type: 'button', onclick: logout }, 'Sign out')
      )
    ),
    h('section', { class: 'membership-section' },
      h('div', { class: 'section-head' },
        h('div', {},
          h('h2', {}, 'Membership'),
          h('p', { class: 'muted' }, me.membership
            ? t('Your {tier} membership saves {percent}% on club purchases.', {
                tier: t(me.membership.name), percent: me.membership.discountPercent
              })
            : t('No membership tier is assigned. Standard accounts receive no discount. Ask an Admin or Owner to assign one.'))
        ),
        h('a', { class: 'btn btn-ghost', href: 'https://t.me/sunnysport_bot', target: '_blank', rel: 'noopener noreferrer' }, 'Sunny Sport on Telegram')
      ),
      h('div', { class: 'membership-tier-grid' }, ...tierCards)
    ),
    h('div', { class: 'profile-grid' },
      h('section', { class: 'card' }, h('h2', {}, 'Edit profile'), profileForm),
      h('section', { class: 'card' },
        h('h2', {}, 'Social links'),
        h('div', { class: 'social-preview' }, ...socials.map(([label, glyph, url]) =>
          url
            ? h('a', { class: 'social-pill', href: url, target: '_blank', rel: 'noopener noreferrer' }, h('span', {}, glyph), label)
            : h('span', { class: 'social-pill muted' }, h('span', {}, glyph), `${label} not linked`)
        )),
        socialForm
      ),
      h('section', { class: 'card' },
        h('h2', {}, 'Phone & OTP'),
        h('p', { class: 'muted small' }, me.phone
          ? `${me.phone} · ${me.phoneVerified ? t('Verified') : t('Not verified')}`
          : t('No phone linked yet.')),
        otpWidget({
          verifyPhone: true,
          title: me.phoneVerified
            ? t('Change or re-verify your phone')
            : t('Add and verify a phone number to sign in with a code.'),
          onVerified: async (data) => {
            state.me = data.user;
            toast(t('Phone linked successfully.'), 'success');
            reloadView();
          }
        })
      ),
      h('section', { class: 'card' }, h('h2', {}, 'Security'), passwordForm),
      h('section', { class: 'card' },
        h('h2', {}, 'Appearance'),
        h('p', { class: 'muted small' }, 'Choose your accent colour. It is saved on this device.'),
        h('div', { class: 'theme-row' },
          h('input', {
            type: 'color', value: currentAccent(), 'aria-label': 'Accent colour',
            oninput: (event) => applyAccent(event.target.value)
          }),
          ...PRESETS.map((color) => h('button', {
            class: 'swatch', type: 'button', style: { background: color },
            'aria-label': `Use ${color}`, onclick: () => applyAccent(color)
          }))
        ),
        h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          onclick: () => { resetAccent(); reloadView(); }
        }, 'Reset to club colours'),
        h('hr', { class: 'divider' }),
        h('p', { class: 'muted small' }, 'Workspace background'),
        h('div', { class: 'theme-row' },
          h('input', {
            type: 'color', value: currentWorkspace(), 'aria-label': 'Workspace background colour',
            oninput: (event) => applyWorkspace(event.target.value)
          }),
          ...WORKSPACE_PRESETS.map((color) => h('button', {
            class: 'swatch', type: 'button', style: { background: color },
            'aria-label': `Use ${color}`, onclick: () => applyWorkspace(color)
          }))
        ),
        h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          onclick: () => { resetWorkspace(); reloadView(); }
        }, 'Reset background')
      ),
      h('section', { class: 'card' },
        h('h2', {}, 'My club'),
        h('div', { class: 'link-list' },
          h('a', { href: '#/orders' }, '📦 My orders'),
          h('a', { href: '#/stadium' }, '📅 My bookings'),
          h('a', { href: '#/cart' }, '🛒 My cart'),
          h('a', { href: '#/players' }, '⚽ Player profiles'),
          isStaff() ? h('a', { href: '#/admin' }, '🛠️ Admin panel') : null
        ),
        h('h3', { class: 'mt' }, 'My teams'),
        myTeams.length
          ? h('div', { class: 'chips' }, ...myTeams.map((team) => h('a', { class: 'chip', href: `#/team/${team.id}` }, `${team.logo || '⚽'} ${team.name} · ${t(team.role)}`)))
          : h('p', { class: 'muted small' }, 'You are not in a team yet. ', h('a', { class: 'text-link', href: '#/teams' }, 'Find a team'))
      )
    )
  );
}
