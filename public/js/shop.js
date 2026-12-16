import {
  state, api, h, frag, money, badge, statusBadge, pageHeader, emptyState, signInPrompt,
  toast, navigate, productCard, imageOrFallback, refreshChrome, reloadView, fmtDateTime, isStaff
} from './core.js';
import { t } from './i18n.js';

const field = (label, control, help) => h('label', { class: 'field' },
  h('span', {}, label), control, help ? h('small', {}, help) : null);

const crumbs = (...links) => h('nav', { class: 'breadcrumbs', 'aria-label': 'Breadcrumb' },
  ...links.flatMap(([label, href], i) => [
    i ? h('span', { class: 'crumb-sep' }, '/') : null,
    href ? h('a', { href }, label) : h('span', {}, label)
  ])
);

export async function shopView(ctx) {
  const q = ctx.query.get('q') || '';
  const category = ctx.query.get('category') || '';
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (category) params.set('category', category);
  const data = await api(`/api/products${params.toString() ? `?${params}` : ''}`);

  const search = h('form', {
    class: 'toolbar-search',
    onsubmit: (event) => {
      event.preventDefault();
      const value = new FormData(search).get('q')?.trim();
      navigate(`/shop${value ? `?q=${encodeURIComponent(value)}` : ''}`);
    }
  },
    h('input', { name: 'q', value: q, placeholder: 'Search jerseys, balls, boots…', 'aria-label': 'Search products' }),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Search')
  );

  const chips = h('div', { class: 'chips' },
    h('a', { class: `chip${!category ? ' active' : ''}`, href: `#/shop${q ? `?q=${encodeURIComponent(q)}` : ''}` }, 'All'),
    ...data.categories.map((c) => h('a', {
      class: `chip${category === c ? ' active' : ''}`,
      href: `#/shop?category=${encodeURIComponent(c)}`
    }, c))
  );

  return frag(
    pageHeader('Club shop', 'Official kit, match gear and training equipment.',
      h('a', { class: 'btn btn-ghost', href: '#/cart' }, `🛒 Cart${state.cart?.count ? ` (${state.cart.count})` : ''}`)),
    h('div', { class: 'toolbar' }, search, chips),
    data.products.length
      ? h('div', { class: 'grid cards' }, ...data.products.map(productCard))
      : h('div', { class: 'card' }, emptyState('🛍️', 'No products found', q || category ? 'Try a different search or category.' : 'The shop is being restocked.', h('a', { class: 'btn btn-ghost', href: '#/shop' }, 'Clear filters')))
  );
}

export async function productView(ctx) {
  const { product } = await api(`/api/products/${ctx.params[0]}`);
  const qty = h('input', { type: 'number', min: 1, max: Math.max(product.stock, 1), value: 1, 'aria-label': 'Quantity' });
  const add = h('button', {
    class: 'btn btn-primary btn-lg',
    type: 'button',
    disabled: !product.stock,
    onclick: async () => {
      if (!state.me) { navigate('/login'); return; }
      try {
        state.cart = await api('/api/cart', { method: 'POST', body: { productId: product.id, qty: Number(qty.value) } });
        refreshChrome();
        toast('Added to cart', 'success');
      } catch (err) { toast(err.message, 'error'); }
    }
  }, product.stock ? 'Add to cart' : 'Out of stock');

  return h('div', { class: 'product-detail' },
    crumbs(['Shop', '#/shop'], [product.category, `#/shop?category=${encodeURIComponent(product.category)}`], [product.name]),
    h('div', { class: 'product-detail-grid' },
      h('div', { class: 'product-hero' }, imageOrFallback(product.image, '🛍️', 'product-detail-photo')),
      h('div', { class: 'product-info' },
        h('div', { class: 'row wrap' }, badge(product.category), product.stock > 0 ? badge(t('{count} in stock', { count: product.stock }), 'green') : badge('Out of stock', 'red')),
        h('h1', {}, product.name),
        h('p', { class: 'price-lg' }, money(product.priceCents)),
        h('p', { class: 'muted' }, product.description || 'Official Sunny Sport Club gear.'),
        h('div', { class: 'buy-row' }, qty, add),
        h('div', { class: 'row wrap' },
          h('a', { class: 'btn btn-ghost', href: '#/cart' }, 'View cart'),
          h('a', { class: 'btn btn-ghost', href: '#/shop' }, 'Continue shopping'),
          isStaff() ? h('a', { class: 'btn btn-ghost', href: '#/admin' }, 'Manage in admin') : null
        ),
        h('div', { class: 'info-card' },
          h('strong', {}, 'Pickup & delivery'),
          h('p', { class: 'muted small' }, 'Order online and pay at pickup or delivery. Club staff will confirm your order.')
        )
      )
    )
  );
}

export async function cartView() {
  if (!state.me) return signInPrompt('Sign in to use your cart.');
  const cart = await api('/api/cart');
  state.cart = cart;

  if (!cart.items.length) {
    return frag(
      pageHeader('Your cart', 'Nothing here yet.'),
      h('div', { class: 'card' }, emptyState('🛒', 'Your cart is empty', 'Add some club gear and come back.', h('a', { class: 'btn btn-primary', href: '#/shop' }, 'Shop now')))
    );
  }

  const changeQty = async (productId, qty) => {
    try {
      state.cart = await api(`/api/cart/${productId}`, { method: 'PATCH', body: { qty } });
      refreshChrome();
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };
  const remove = async (productId) => {
    try {
      state.cart = await api(`/api/cart/${productId}`, { method: 'DELETE' });
      refreshChrome();
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };

  const items = cart.items.map((item) => h('div', { class: 'cart-item' },
    h('div', { class: 'cart-media' }, imageOrFallback(item.image, '🛍️', 'cart-product-photo')),
    h('div', { class: 'cart-info' },
      h('a', { class: 'cart-name', href: `#/product/${item.productId}` }, item.name),
      h('span', { class: 'muted small' }, t('{price} each', { price: money(item.priceCents) }))
    ),
    h('div', { class: 'qty-control' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Decrease', onclick: () => changeQty(item.productId, item.qty - 1) }, '−'),
      h('span', {}, item.qty),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Increase', onclick: () => changeQty(item.productId, item.qty + 1) }, '+')
    ),
    h('strong', { class: 'cart-line' }, money(item.lineTotalCents)),
    h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': `Remove ${item.name}`, onclick: () => remove(item.productId) }, '✕')
  ));

  const error = h('p', { class: 'form-error', role: 'alert' });
  const submit = h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'submit' }, `${t('Place order')} · ${money(cart.totalCents)}`);
  const form = h('form', { class: 'form card checkout-card' },
    h('h2', {}, 'Checkout'),
    h('div', { class: 'form-grid' },
      field('Contact name', h('input', { name: 'contactName', required: true, maxlength: 100, value: state.me.displayName })),
      field('Phone', h('input', { name: 'contactPhone', maxlength: 40, placeholder: '020 123 456' })),
      field('Delivery address', h('textarea', { name: 'address', required: true, rows: 2, maxlength: 400, placeholder: 'Street, village, district…' })),
      field('Note', h('input', { name: 'note', maxlength: 300, placeholder: 'Optional note for staff' }))
    ),
    error,
    submit
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    const fd = new FormData(form);
    try {
      const data = await api('/api/orders', {
        method: 'POST',
        body: {
          contactName: fd.get('contactName'),
          contactPhone: fd.get('contactPhone'),
          address: fd.get('address'),
          note: fd.get('note')
        }
      });
      state.cart = null;
      refreshChrome();
      toast(t('Order #{id} placed!', { id: data.order.id }), 'success');
      navigate('/orders');
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
    }
  });

  return frag(
    pageHeader('Your cart', t('{count} items ready to order.', { count: cart.count })),
    h('div', { class: 'cart-layout' },
      h('div', { class: 'card cart-list' }, ...items,
        h('div', { class: 'cart-pricing' },
          h('div', { class: 'row between' }, h('span', {}, 'Subtotal'), h('strong', {}, money(cart.subtotalCents))),
          cart.membership
            ? h('div', { class: 'row between membership-savings' },
                h('span', {}, t('Membership discount ({percent}%)', { percent: cart.discountPercent })),
                h('strong', {}, `−${money(cart.discountCents)}`)
              )
            : h('p', { class: 'muted small' }, t('No membership tier is assigned. Standard accounts receive no discount. Ask an Admin or Owner to assign one.')),
          h('div', { class: 'row between cart-total' }, h('span', {}, 'Total'), h('strong', {}, money(cart.totalCents)))
        )
      ),
      form
    )
  );
}

export async function ordersView() {
  if (!state.me) return signInPrompt('Sign in to see your orders.');
  const { orders } = await api('/api/orders');
  return frag(
    pageHeader('My orders', 'Track your shop orders and pickup status.',
      h('a', { class: 'btn btn-ghost', href: '#/shop' }, 'Continue shopping')),
    orders.length
      ? h('div', { class: 'stack' }, ...orders.map((order) => h('article', { class: 'card order-card' },
          h('div', { class: 'row between wrap' },
            h('div', {},
              h('h3', {}, t('Order #{id}', { id: order.id })),
              h('span', { class: 'muted small' }, fmtDateTime(order.createdAt))
            ),
            statusBadge(order.status)
          ),
          h('ul', { class: 'order-items' }, ...order.items.map((item) =>
            h('li', {}, h('span', {}, `${item.name} × ${item.qty}`), h('strong', {}, money(item.lineTotalCents)))
          )),
          h('div', { class: 'row between wrap' },
            h('span', { class: 'muted small' }, order.address ? t('Deliver to: {address}', { address: order.address }) : ''),
            h('div', { class: 'order-pricing' },
              h('span', {}, t('Subtotal: {amount}', { amount: money(order.subtotalCents) })),
              order.discountCents ? h('span', { class: 'membership-savings' }, t('Membership discount ({percent}%): −{amount}', { percent: order.discountPercent, amount: money(order.discountCents) })) : null,
              h('strong', {}, money(order.totalCents))
            )
          )
        )))
      : h('div', { class: 'card' }, emptyState('📦', 'No orders yet', 'Your shop orders will show up here.', h('a', { class: 'btn btn-primary', href: '#/shop' }, 'Go shopping')))
  );
}
