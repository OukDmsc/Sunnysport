import {
  state, api, h, frag, avatar, badge, statusBadge, roleBadge, pageHeader, emptyState,
  signInPrompt, toast, formModal, confirmDialog, money, fmtDate, fmtDateTime,
  hourLabel, imageOrFallback, isStaff, isAdmin, canManageAccounts, canViewAccounts,
  reloadView, broadcastSessionRefresh, setCurrentUser
} from './core.js';
import { t } from './i18n.js';
import { identityFor, roleIcon, workspaceTabsFor } from './role-design.js';

const statCard = (icon, label, value) => h('div', { class: 'stat-card card' },
  h('span', { class: 'stat-icon', 'aria-hidden': 'true' }, icon),
  h('strong', {}, value),
  h('span', { class: 'muted small' }, label)
);

function table(head, rows) {
  return h('div', { class: 'table-wrap' },
    h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, ...head.map((label) => h('th', {}, label)))),
      h('tbody', {}, ...rows.map((cells) => h('tr', {}, ...cells.map((cell) => h('td', {}, cell)))))
    )
  );
}

async function decodeCatalogPhoto(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file); } catch { /* use image element fallback */ }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be opened.')); };
    image.src = url;
  });
}

function removeEdgeBackground(context, width, height) {
  const image = context.getImageData(0, 0, width, height);
  const { data } = image;
  const samples = [[], [], []];
  const step = Math.max(1, Math.floor((width + height) / 400));
  const sample = (x, y) => {
    const offset = (y * width + x) * 4;
    if (data[offset + 3] < 220) return;
    for (let channel = 0; channel < 3; channel++) samples[channel].push(data[offset + channel]);
  };
  for (let x = 0; x < width; x += step) { sample(x, 0); sample(x, height - 1); }
  for (let y = 0; y < height; y += step) { sample(0, y); sample(width - 1, y); }
  const median = (values) => {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] || 0;
  };
  const background = samples.map(median);
  const pixelCount = width * height;
  const visited = new Uint8Array(pixelCount);
  const queue = new Uint32Array(pixelCount);
  let head = 0;
  let tail = 0;
  let removed = 0;
  const enqueue = (index) => {
    if (index >= 0 && index < pixelCount && !visited[index]) {
      visited[index] = 1;
      queue[tail++] = index;
    }
  };
  const colorMatches = (index) => {
    const offset = index * 4;
    const red = data[offset] - background[0];
    const green = data[offset + 1] - background[1];
    const blue = data[offset + 2] - background[2];
    return red * red + green * green + blue * blue <= 52 * 52 * 3;
  };

  for (let x = 0; x < width; x++) { enqueue(x); enqueue((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { enqueue(y * width); enqueue(y * width + width - 1); }

  while (head < tail) {
    const index = queue[head++];
    if (!colorMatches(index)) continue;
    data[index * 4 + 3] = 0;
    removed++;
    const x = index % width;
    if (x > 0) enqueue(index - 1);
    if (x + 1 < width) enqueue(index + 1);
    if (index >= width) enqueue(index - width);
    if (index + width < pixelCount) enqueue(index + width);
  }

  context.putImageData(image, 0, 0);
  return removed;
}

function canvasBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function blobDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The processed image could not be read.'));
    reader.readAsDataURL(blob);
  });
}

async function processCatalogPhoto(file) {
  if (!['image/jpeg', 'image/png'].includes(file.type)) throw new Error('Choose a JPG or PNG image.');
  if (file.size > 12 * 1024 * 1024) throw new Error('Choose an image smaller than 12 MB.');
  const image = await decodeCatalogPhoto(file);
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) throw new Error('This image could not be opened.');

  try {
    for (const maxEdge of [720, 600, 480, 360]) {
      const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
      const width = Math.max(1, Math.round(sourceWidth * scale));
      const height = Math.max(1, Math.round(sourceHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Photo processing is not supported by this browser.');
      context.drawImage(image, 0, 0, width, height);
      const removedPixels = removeEdgeBackground(context, width, height);
      let blob = await canvasBlob(canvas, 'image/webp', 0.88);
      if (!blob) throw new Error('This image could not be processed.');
      if (blob.type !== 'image/webp') blob = await canvasBlob(canvas, 'image/png');
      if (blob && blob.size <= 560 * 1024) return { src: await blobDataUrl(blob), removedPixels };
    }
  } finally {
    image.close?.();
  }
  throw new Error('The processed image is too large. Choose a simpler photo.');
}

const select = (value, options, onchange, label) => h('select', {
  'aria-label': label, value, onchange: (event) => onchange(event.target.value)
}, ...options.map((option) => {
  const [optionValue, optionLabel] = Array.isArray(option) ? option : [option, option];
  return h('option', { value: optionValue, selected: optionValue === value }, optionLabel);
}));

export async function adminView(ctx) {
  if (!state.me) return signInPrompt('Sign in to manage the club.');
  if (!isStaff()) {
    return h('div', { class: 'card center-card' },
      emptyState('🔒', 'Staff only', 'You need a staff, admin or owner account to open the admin panel.',
        h('a', { class: 'btn btn-primary', href: '#/profile' }, 'Go to my profile'))
    );
  }
  const tab = ctx.query.get('tab') || 'overview';
  const identity = identityFor(state.me);
  const tabLabels = {
    overview: 'Overview', products: 'Shop', pitches: 'Pitches', bookings: 'Bookings',
    orders: 'Orders', alerts: 'Alerts', players: 'Players',
    'team-requests': 'Team requests', users: 'Users', system: 'Technical status'
  };
  const tabs = workspaceTabsFor(state.me)
    .filter((id) => id !== 'users' || canViewAccounts())
    .map((id) => [id, tabLabels[id]]);
  const active = tabs.some(([id]) => id === tab) ? tab : 'overview';

  const view = frag(
    pageHeader(identity.navLabel, identity.description,
      h('a', { class: 'btn btn-ghost', href: '#/' }, 'Back to site')),
    h('div', { class: `workspace-identity identity-${identity.key}`, style: { '--identity-accent': identity.accent } },
      roleIcon(identity),
      h('div', {}, h('strong', {}, identity.label), h('span', { class: 'muted small' }, identity.welcome))
    ),
    h('div', { class: 'segmented admin-tabs' }, ...tabs.map(([id, label]) =>
      h('a', { class: id === active ? 'active' : '', href: `#/admin?tab=${id}` }, label)
    )),
    h('div', { class: 'admin-content' }, await renderTab(active))
  );
  requestAnimationFrame(() => document.querySelector('.admin-tabs a.active')?.scrollIntoView({ block: 'nearest', inline: 'center' }));
  return view;
}

async function renderTab(tab) {
  if (tab === 'overview') return overviewTab();
  if (tab === 'products') return productsTab();
  if (tab === 'pitches') return pitchesTab();
  if (tab === 'bookings') return bookingsTab();
  if (tab === 'orders') return ordersTab();
  if (tab === 'alerts') return alertsTab();
  if (tab === 'players') return playersTab();
  if (tab === 'team-requests') return teamRequestsTab();
  if (tab === 'users') return usersTab();
  if (tab === 'system') return systemTab();
  return emptyState('🧭', 'Unknown tab');
}

async function systemTab() {
  if (state.me?.role !== 'dev') throw new Error('Developer diagnostics are not available for this account.');
  const [health, config] = await Promise.all([api('/api/health'), api('/api/config')]);
  return frag(
    h('h2', {}, 'Technical status'),
    h('div', { class: 'system-status-grid' },
      h('section', { class: 'card' }, h('h3', {}, 'API health'), badge(health.ok ? 'Online' : 'Unavailable', health.ok ? 'green' : 'red'), h('p', { class: 'muted small' }, health.club)),
      h('section', { class: 'card' }, h('h3', {}, 'Application mode'), h('p', {}, config.aiMode === 'llm' ? 'AI provider configured' : 'Local AI mode'), h('p', { class: 'muted small' }, `${config.languages.length} interface languages`)),
      h('section', { class: 'card' }, h('h3', {}, 'Membership catalog'), h('p', {}, `${config.membershipTiers.length} tiers available`), h('p', { class: 'muted small' }, 'No credentials, secrets, or production logs are exposed here.'))
    )
  );
}

/* ------------------------------- Overview ----------------------------- */

async function overviewTab() {
  const [{ stats }, { activity }] = await Promise.all([
    api('/api/admin/stats'), api('/api/admin/activity')
  ]);
  return frag(
    h('div', { class: 'stats-grid' },
      statCard('👥', 'Members', stats.users),
      statCard('📦', 'Orders', stats.orders),
      statCard('🏟️', 'Pitches', stats.pitches),
      statCard('📅', 'Bookings', stats.bookings),
      statCard('⚽', 'Players', stats.players),
      statCard('👥', 'Teams', stats.teams),
      statCard('🛍️', 'Products', stats.products),
      statCard('💰', 'Revenue', money(stats.revenueCents))
    ),
    h('div', { class: 'card' },
      h('h2', {}, 'Needs attention'),
      h('div', { class: 'attention-grid' },
        h('a', { class: 'attention-item', href: '#/admin?tab=orders' }, h('strong', {}, stats.pendingOrders), h('span', {}, 'pending orders')),
        h('a', { class: 'attention-item', href: '#/admin?tab=bookings' }, h('strong', {}, stats.upcomingBookings), h('span', {}, 'upcoming bookings')),
        h('a', { class: 'attention-item', href: '#/admin?tab=products' }, h('strong', {}, stats.products), h('span', {}, 'products in the shop')),
        h('a', { class: 'attention-item', href: '#/admin?tab=users' }, h('strong', {}, stats.users), h('span', {}, 'member accounts'))
      )
    ),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' },
        h('div', {}, h('h2', {}, 'Recent activity'), h('p', { class: 'muted' }, 'Latest shop orders and pitch bookings.'))),
      activity.length ? table(['Activity', 'Member', 'Details', 'Created', 'Status'], activity.map((item) => [
        `${item.kind} ${item.reference}`,
        item.person,
        item.kind === 'Order'
          ? money(item.totalCents)
          : `${item.pitchName} · ${fmtDate(`${item.date}T00:00:00`)} · ${hourLabel(item.startHour)} - ${hourLabel(item.startHour + item.hours)}`,
        fmtDateTime(item.createdAt),
        statusBadge(item.status)
      ])) : h('div', { class: 'muted' }, 'No recent orders or bookings.')
    )
  );
}

/* ------------------------------- Alerts ------------------------------ */

async function alertsTab() {
  const { configured } = await api('/api/admin/telegram');
  const sendTest = async () => {
    try {
      await api('/api/admin/telegram/test', { method: 'POST', body: {} });
      toast('Test alert sent to Telegram', 'success');
    } catch (err) { toast(err.message, 'error'); }
  };

  return frag(
    h('h2', {}, 'Telegram alerts'),
    h('div', { class: 'card' },
      h('div', { class: 'row between wrap' },
        h('div', {},
          h('strong', {}, 'Delivery status'),
          h('p', { class: 'muted small' }, configured ? 'Telegram is configured for this environment.' : 'Telegram is not configured for this environment.')
        ),
        badge(configured ? 'Connected' : 'Not configured', configured ? 'green' : 'grey')
      ),
      h('p', { class: 'muted small' }, 'Alerts cover new orders, new pitch bookings, and order or booking status changes.'),
      configured
        ? h('button', { class: 'btn btn-primary', type: 'button', onclick: sendTest }, 'Send test alert')
        : h('p', { class: 'muted small' }, 'Configure TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in the server environment. Add the bot to the staff group to deliver alerts there.')
    )
  );
}

/* -------------------------------- Shop -------------------------------- */

async function productsTab() {
  const { products } = await api('/api/products?all=1');

  const openForm = (product = null) => {
    let uploadedImage = '';
    let imageTextChanged = false;
    const originalImage = product?.image || '';
    const imageInput = {
      name: 'image', label: 'Emoji or image URL (optional)',
      value: originalImage.startsWith('data:image/') ? '' : originalImage,
      oninput: (event) => {
        imageTextChanged = true;
        uploadedImage = '';
        photoPreview.replaceChildren(imageOrFallback(event.target.value, '🛍️', 'catalog-photo-preview'));
        photoStatus.textContent = 'Manual image value selected.';
      }
    };
    const photoStatus = h('p', { class: 'muted small' }, 'A plain, evenly colored background gives the best removal result.');
    const photoPreview = h('div', { class: 'catalog-image-preview' },
      imageOrFallback(originalImage, '🛍️', 'catalog-photo-preview')
    );
    return formModal({
      title: product ? `Edit ${product.name}` : 'New product',
      submitLabel: product ? 'Save product' : 'Create product',
      wide: true,
      fields: [
        { name: 'name', label: 'Product name', required: true, value: product?.name },
        { name: 'description', label: 'Description', type: 'textarea', value: product?.description },
        { name: 'price', label: 'Price (club currency)', type: 'number', min: 0, step: '0.01', required: true, value: product ? (product.priceCents / 100).toFixed(2) : '' },
        { name: 'category', label: 'Category', value: product?.category || 'Gear' },
        imageInput,
        { name: 'productPhoto', label: 'Upload product photo (JPG or PNG)', type: 'file', accept: 'image/jpeg,image/png', capture: 'environment', onchange: async (event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          photoStatus.textContent = 'Removing plain background and preparing image…';
          try {
            const result = await processCatalogPhoto(file);
            uploadedImage = result.src;
            imageTextChanged = false;
            photoPreview.replaceChildren(imageOrFallback(uploadedImage, '🛍️', 'catalog-photo-preview'));
            photoStatus.textContent = result.removedPixels
              ? 'Transparent background ready. Save product to use this photo.'
              : 'No plain background was found; image is resized and ready without removal.';
          } catch (error) {
            event.target.value = '';
            photoStatus.textContent = error.message;
          }
        } },
        { type: 'custom', content: h('div', { class: 'catalog-photo-tools' }, photoStatus, photoPreview) },
        { name: 'stock', label: 'Stock', type: 'number', min: 0, value: product?.stock ?? 0 },
        { name: 'active', label: 'Visible in shop', type: 'checkbox', value: product ? product.active : true }
      ],
      onSubmit: async (values) => {
        const body = {
          name: values.name, description: values.description, category: values.category,
          image: uploadedImage || (imageTextChanged ? values.image : originalImage),
          stock: Number(values.stock), active: values.active,
          priceCents: Math.round(Number(values.price) * 100)
        };
        if (product) await api(`/api/products/${product.id}`, { method: 'PATCH', body });
        else await api('/api/products', { method: 'POST', body });
        toast(product ? 'Product updated' : 'Product created', 'success');
        reloadView();
      }
    });
  };

  const toggle = async (product) => {
    try {
      await api(`/api/products/${product.id}`, { method: 'PATCH', body: { active: !product.active } });
      toast(product.active ? 'Product hidden from shop' : 'Product visible in shop', 'success');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };

  return frag(
    h('div', { class: 'row between wrap' }, h('h2', {}, 'Shop products'), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openForm() }, '+ New product')),
    products.length ? table(['Product', 'Category', 'Price', 'Stock', 'Status', 'Actions'], products.map((product) => [
      h('div', { class: 'row' }, h('span', { class: 'mini-media' }, imageOrFallback(product.image, '🛍️', 'mini-media-photo')), h('strong', {}, product.name)),
      product.category,
      money(product.priceCents),
      product.stock,
      product.active ? badge('visible', 'green') : badge('hidden', 'grey'),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openForm(product) }, 'Edit'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => toggle(product) }, product.active ? 'Hide' : 'Show')
      )
    ])) : h('div', { class: 'card' }, emptyState('🛍️', 'No products', 'Create your first product.', h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openForm() }, 'New product')))
  );
}

/* ------------------------------- Pitches ------------------------------ */

async function pitchesTab() {
  const { pitches } = await api('/api/pitches?all=1');

  const openForm = (pitch = null) => formModal({
    title: pitch ? `Edit ${pitch.name}` : 'New pitch',
    submitLabel: pitch ? 'Save pitch' : 'Create pitch',
    fields: [
      { name: 'name', label: 'Pitch name', required: true, value: pitch?.name },
      { name: 'kind', label: 'Type', value: pitch?.kind || 'Football', placeholder: '11v11, 7v7, Futsal…' },
      { name: 'surface', label: 'Surface', value: pitch?.surface || 'Grass' },
      { name: 'price', label: 'Price per hour', type: 'number', min: 0, step: '0.01', required: true, value: pitch ? (pitch.pricePerHourCents / 100).toFixed(2) : '' },
      { name: 'openHour', label: 'Opens at', type: 'select', value: pitch?.openHour ?? 8, options: Array.from({ length: 13 }, (_, i) => [String(i + 8), hourLabel(i + 8)]) },
      { name: 'closeHour', label: 'Closes at', type: 'select', value: pitch?.closeHour ?? 21, options: Array.from({ length: 13 }, (_, i) => [String(i + 9), hourLabel(i + 9)]) },
      { name: 'image', label: 'Image (emoji or URL)', value: pitch?.image },
      { name: 'active', label: 'Open for booking', type: 'checkbox', value: pitch ? pitch.active : true }
    ],
    onSubmit: async (values) => {
      const body = {
        name: values.name, kind: values.kind, surface: values.surface, image: values.image,
        openHour: Number(values.openHour), closeHour: Number(values.closeHour), active: values.active,
        pricePerHourCents: Math.round(Number(values.price) * 100)
      };
      if (pitch) await api(`/api/pitches/${pitch.id}`, { method: 'PATCH', body });
      else await api('/api/pitches', { method: 'POST', body });
      toast(pitch ? 'Pitch updated' : 'Pitch created', 'success');
      reloadView();
    }
  });

  const toggle = async (pitch) => {
    try {
      await api(`/api/pitches/${pitch.id}`, { method: 'PATCH', body: { active: !pitch.active } });
      toast(pitch.active ? 'Pitch closed' : 'Pitch opened', 'success');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };

  return frag(
    h('div', { class: 'row between wrap' }, h('h2', {}, 'Stadium pitches'), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openForm() }, '+ New pitch')),
    pitches.length ? table(['Pitch', 'Type', 'Price/hour', 'Hours', 'Status', 'Actions'], pitches.map((pitch) => [
      h('div', { class: 'row' }, h('span', { class: 'mini-media' }, pitch.image || '🏟️'), h('strong', {}, pitch.name)),
      `${pitch.kind} · ${pitch.surface}`,
      money(pitch.pricePerHourCents),
      `${hourLabel(pitch.openHour)} - ${hourLabel(pitch.closeHour)}`,
      pitch.active ? badge('open', 'green') : badge('closed', 'red'),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openForm(pitch) }, 'Edit'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => toggle(pitch) }, pitch.active ? 'Close' : 'Open')
      )
    ])) : h('div', { class: 'card' }, emptyState('🏟️', 'No pitches', 'Create your first pitch.', h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openForm() }, 'New pitch')))
  );
}

/* ------------------------------- Bookings ----------------------------- */

async function bookingsTab() {
  const { bookings } = await api('/api/bookings?all=1');
  const statuses = ['pending', 'confirmed', 'completed', 'cancelled'];
  const update = async (booking, status) => {
    try {
      await api(`/api/bookings/${booking.id}`, { method: 'PATCH', body: { status } });
      toast(`Booking #${booking.id} set to ${status}`, 'success');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };
  return frag(
    h('h2', {}, 'All bookings'),
    bookings.length ? table(['#', 'Pitch', 'Member', 'Date', 'Time', 'Total', 'Status'], bookings.map((booking) => [
      `#${booking.id}`,
      booking.pitchName,
      booking.userName,
      fmtDate(`${booking.date}T00:00:00`),
      `${hourLabel(booking.startHour)} - ${hourLabel(booking.startHour + booking.hours)}`,
      money(booking.totalCents),
      select(booking.status, statuses, (value) => update(booking, value), `Status for booking ${booking.id}`)
    ])) : h('div', { class: 'card' }, emptyState('📅', 'No bookings yet', 'Bookings will appear here.'))
  );
}

/* -------------------------------- Orders ------------------------------ */

async function ordersTab() {
  const { orders } = await api('/api/orders?all=1');
  const statuses = ['pending', 'paid', 'shipped', 'completed', 'cancelled'];
  const update = async (order, status) => {
    if (status === 'cancelled' && !(await confirmDialog(`Cancel order #${order.id}? Stock will be returned.`, { confirmLabel: 'Cancel order', danger: true }))) {
      reloadView();
      return;
    }
    try {
      await api(`/api/orders/${order.id}`, { method: 'PATCH', body: { status } });
      toast(`Order #${order.id} set to ${status}`, 'success');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };
  return frag(
    h('h2', {}, 'All orders'),
    orders.length ? table(['#', 'Customer', 'Items', 'Total', 'Placed', 'Status'], orders.map((order) => [
      `#${order.id}`,
      order.userName,
      t('{count} item(s)', { count: order.items.reduce((n, item) => n + item.qty, 0) }),
      money(order.totalCents),
      fmtDateTime(order.createdAt),
      select(order.status, statuses, (value) => update(order, value), `Status for order ${order.id}`)
    ])) : h('div', { class: 'card' }, emptyState('📦', 'No orders yet', 'Shop orders will appear here.'))
  );
}

/* ------------------------------- Players ------------------------------ */

async function playersTab() {
  const { players } = await api('/api/players');

  const openForm = (player = null) => formModal({
    title: player ? `Edit ${player.name}` : 'New player',
    submitLabel: player ? 'Save player' : 'Create player',
    fields: [
      { name: 'name', label: 'Player name', required: true, value: player?.name },
      { name: 'club', label: 'Club', value: player?.club },
      { name: 'position', label: 'Position', value: player?.position },
      { name: 'nationality', label: 'Nationality', value: player?.nationality },
      { name: 'number', label: 'Shirt number', type: 'number', min: 0, max: 999, value: player?.number ?? '' },
      { name: 'photo', label: 'Photo (emoji or URL)', value: player?.photo },
      { name: 'bio', label: 'Bio', type: 'textarea', value: player?.bio }
    ],
    onSubmit: async (values) => {
      if (player) await api(`/api/players/${player.id}`, { method: 'PATCH', body: values });
      else await api('/api/players', { method: 'POST', body: values });
      toast(player ? 'Player updated' : 'Player created', 'success');
      reloadView();
    }
  });

  const remove = async (player) => {
    const ok = await confirmDialog(`Delete ${player.name}?`, { confirmLabel: 'Delete player', danger: true });
    if (!ok) return;
    try {
      await api(`/api/players/${player.id}`, { method: 'DELETE' });
      toast('Player deleted');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };

  return frag(
    h('div', { class: 'row between wrap' }, h('h2', {}, 'Player profiles'), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openForm() }, '+ New player')),
    players.length ? table(['Player', 'Club', 'Position', 'Actions'], players.map((player) => [
      h('div', { class: 'row' }, h('span', { class: 'mini-media' }, player.photo || '⚽'), h('strong', {}, player.name)),
      player.club || '—',
      player.position || '—',
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => openForm(player) }, 'Edit'),
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => remove(player) }, 'Delete')
      )
    ])) : h('div', { class: 'card' }, emptyState('⚽', 'No players', 'Add the first player profile.', h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openForm() }, 'New player')))
  );
}

/* ---------------------------- Team requests --------------------------- */

async function teamRequestsTab() {
  const { requests } = await api('/api/team-requests?all=1');

  const approve = async (request) => {
    const ok = await confirmDialog(`Approve "${request.name}"? ${request.userName} becomes the team leader.`, { confirmLabel: 'Approve team' });
    if (!ok) return;
    try {
      await api(`/api/team-requests/${request.id}`, { method: 'PATCH', body: { status: 'approved' } });
      toast('Team created', 'success');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };
  const reject = (request) => formModal({
    title: `Reject ${request.name}`,
    submitLabel: 'Reject request',
    fields: [{ name: 'note', label: 'Reason (optional)', type: 'textarea' }],
    onSubmit: async (values) => {
      await api(`/api/team-requests/${request.id}`, { method: 'PATCH', body: { status: 'rejected', note: values.note } });
      toast('Request rejected', 'success');
      reloadView();
    }
  });

  return frag(
    h('h2', {}, 'Team requests'),
    requests.length
      ? table(['Requester', 'Team', 'City', 'Status', 'Note', 'Requested', 'Actions'], requests.map((request) => [
          request.userName,
          h('div', {},
            h('strong', {}, `${request.logo || '⚽'} ${request.name}`),
            h('span', { class: 'muted small block' }, request.description || '')
          ),
          request.city || '—',
          statusBadge(request.status),
          request.note || '—',
          fmtDate(request.createdAt),
          request.status === 'pending'
            ? h('div', { class: 'row' },
                h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => approve(request) }, 'Approve'),
                h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => reject(request) }, 'Reject'))
            : h('span', { class: 'muted small' }, request.reviewerName || '—')
        ]))
      : h('div', { class: 'card' }, emptyState('📝', 'No team requests', 'Requests from members will appear here.'))
  );
}

/* -------------------------------- Users ------------------------------- */

async function usersTab() {
  const [{ users }, { membershipTiers }] = await Promise.all([
    api('/api/admin/users'), api('/api/config')
  ]);
  const me = state.me;
  const devDirectory = me.role === 'dev';
  const roles = ['dev', 'owner', 'admin', 'staff', 'user'];

  const setRole = async (user, role) => {
    try {
      await api(`/api/admin/users/${user.id}`, { method: 'PATCH', body: { role } });
      toast(`${user.displayName} is now ${role}`, 'success');
      broadcastSessionRefresh();
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };
  const toggleStatus = async (user) => {
    const status = user.status === 'active' ? 'blocked' : 'active';
    if (status === 'blocked' && !(await confirmDialog(`Block ${user.displayName}? They will be signed out.`, { confirmLabel: 'Block account', danger: true }))) return;
    try {
      await api(`/api/admin/users/${user.id}`, { method: 'PATCH', body: { status } });
      toast(`${user.displayName} is now ${status}`, 'success');
      broadcastSessionRefresh();
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };
  const createAccount = () => formModal({
    title: 'New staff or privileged account',
    submitLabel: 'Create account',
    fields: [
      { name: 'username', label: 'Username', required: true },
      { name: 'password', label: 'Password', type: 'password', required: true },
      { name: 'role', label: 'Role', type: 'select', options: me.role === 'owner'
        ? [['staff', 'Staff'], ['admin', 'Admin'], ['owner', 'Owner'], ['dev', 'Developer']]
        : [['staff', 'Staff']], value: 'staff' }
    ],
    onSubmit: async (values) => {
      await api('/api/admin/users', { method: 'POST', body: values });
      toast('Account created', 'success');
      broadcastSessionRefresh();
      reloadView();
    }
  });
  const setMembership = async (user, membershipTier) => {
    try {
      const result = await api(`/api/admin/users/${user.id}`, { method: 'PATCH', body: { membershipTier } });
      if (state.me?.id === user.id) setCurrentUser({ ...state.me, membership: result.user.membership });
      toast(t('Membership updated for {name}', { name: user.displayName }), 'success');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };
  const canManageStatus = (user) => user.id !== me.id && (
    me.role === 'owner' || (me.role === 'admin' && ['user', 'staff'].includes(user.role))
  );
  const membershipTone = { bronze: 'bronze', silver: 'silver', gold: 'gold', diamond: 'diamond' };
  const canSetRole = (user) => user.id !== me.id && (
    ['dev', 'admin', 'owner'].includes(me.role)
  );
  const canSetMembership = (user) => user.id !== me.id && ['dev', 'admin', 'owner'].includes(me.role);

  return frag(
    h('div', { class: 'row between wrap' },
      h('h2', {}, devDirectory ? 'Account directory' : 'Member accounts'),
      !devDirectory ? h('button', { class: 'btn btn-primary', type: 'button', onclick: createAccount }, 'New account') : null
    ),
    table(devDirectory ? ['Member', 'Role', 'Membership', 'Status', 'Joined'] : ['Member', 'Email', 'Role', 'Membership', 'Status', 'Joined', 'Actions'], users.map((user) => {
      const cells = [
        h('div', { class: 'row' }, avatar(user.avatar, user.displayName, 'sm'), h('strong', {}, user.displayName), h('span', { class: 'muted small' }, `@${user.username}`))
      ];
      if (!devDirectory) cells.push(user.email);
      cells.push(canSetRole(user)
        ? select(user.role, roles, (value) => setRole(user, value), `Role for ${user.displayName}`)
        : roleBadge(user.role));
      cells.push(canSetMembership(user)
        ? select(user.membership?.id || 'none', [
            ['none', t('Standard · no tier')],
            ...membershipTiers.map((tier) => [tier.id, `${t(tier.name)} · ${tier.discountPercent}%`])
          ], (value) => setMembership(user, value), `Membership for ${user.displayName}`)
        : user.membership
          ? badge(`${t(user.membership.name)} · ${user.membership.discountPercent}%`, membershipTone[user.membership.id])
          : badge('Standard · no discount', 'grey'));
      cells.push(statusBadge(user.status), fmtDate(user.createdAt));
      if (!devDirectory) cells.push(canManageStatus(user)
        ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => toggleStatus(user) }, user.status === 'active' ? 'Block' : 'Unblock')
        : h('span', { class: 'muted small' }, '—'));
      return cells;
    }))
  );
}
