import { all, get, run, tx } from '../db.js';
import {
  ApiError, idParam, integer, oneOf, optionalText, requireRole, route, text
} from '../lib.js';
import { membershipDiscount, membershipTier } from '../membership.js';
import { sendTelegramAlert } from '../telegram.js';

const productOut = (p) => ({
  id: p.id, name: p.name, description: p.description, priceCents: p.price_cents,
  category: p.category, image: p.image, stock: p.stock, active: !!p.active, createdAt: p.created_at
});

const orderStatuses = ['pending', 'paid', 'shipped', 'completed', 'cancelled'];

function productImage(value, current = '') {
  if (value === undefined) return current;
  const image = optionalText(value, 'Image', { max: 850_000 });
  if (!image) return '';
  if (image.startsWith('data:')) {
    const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
    if (!match) throw new ApiError(400, 'Upload a JPG, PNG or WebP product image.');
    const padding = match[1].endsWith('==') ? 2 : match[1].endsWith('=') ? 1 : 0;
    const imageBytes = Math.floor(match[1].length * 3 / 4) - padding;
    if (imageBytes > 560 * 1024) throw new ApiError(413, 'Processed product images must be smaller than 560 KB.');
    return image;
  }
  if (image.length > 500) throw new ApiError(400, 'Image URLs must be at most 500 characters.');
  return image;
}

async function orderItems(orderId) {
  const rows = await all('SELECT product_id, name, unit_price_cents, qty FROM order_items WHERE order_id = ? ORDER BY id', orderId);
  return rows.map((i) => ({
    productId: i.product_id, name: i.name, unitPriceCents: i.unit_price_cents, qty: i.qty,
    lineTotalCents: i.unit_price_cents * i.qty
  }));
}

async function orderOut(o) {
  return {
    id: o.id, userId: o.user_id, userName: o.user_name || null, status: o.status,
    subtotalCents: o.subtotal_cents || o.total_cents,
    discountCents: o.discount_cents || 0,
    discountPercent: o.discount_percent || 0,
    totalCents: o.total_cents, contactName: o.contact_name, contactPhone: o.contact_phone,
    address: o.address, note: o.note, createdAt: o.created_at, items: await orderItems(o.id)
  };
}

function productValues(body, existing = null) {
  const base = existing ?? { name: '', description: '', price_cents: 0, category: 'Gear', image: '', stock: 0, active: 1 };
  return {
    name: body.name !== undefined ? text(body.name, 'Product name', { max: 120 }) : base.name,
    description: body.description !== undefined ? optionalText(body.description, 'Description', { max: 1000 }) : base.description,
    priceCents: body.priceCents !== undefined ? integer(body.priceCents, 'Price', { max: 100_000_000 }) : base.price_cents,
    category: body.category !== undefined ? text(body.category, 'Category', { max: 40 }) : base.category,
    image: productImage(body.image, base.image),
    stock: body.stock !== undefined ? integer(body.stock, 'Stock', { max: 100_000 }) : base.stock,
    active: body.active !== undefined ? (body.active ? 1 : 0) : base.active
  };
}

async function listProducts(ctx) {
  const q = String(ctx.query.get('q') || '').trim();
  const category = String(ctx.query.get('category') || '').trim();
  const staff = ctx.user && ['staff', 'admin', 'owner', 'dev'].includes(ctx.user.role);
  const includeInactive = staff && ctx.query.get('all') === '1';
  const where = [];
  const args = [];
  if (!includeInactive) where.push('active = 1');
  if (q) { where.push('(name ILIKE ? OR description ILIKE ? OR category ILIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (category) { where.push('category = ?'); args.push(category); }
  const rows = await all(`SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY active DESC, name`, ...args);
  const categories = [...new Set((await all('SELECT DISTINCT category FROM products WHERE active = 1 ORDER BY category')).map((r) => r.category))];
  return { products: rows.map(productOut), categories };
}

async function getProduct(ctx) {
  const p = await get('SELECT * FROM products WHERE id = ?', idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Product not found.');
  return { product: productOut(p) };
}

async function createProduct(ctx) {
  requireRole(ctx.user, 'staff');
  const v = productValues(ctx.body);
  const product = await get(`INSERT INTO products (name,description,price_cents,category,image,stock,active,created_at)
    VALUES (?,?,?,?,?,?,?,?) RETURNING *`, v.name, v.description, v.priceCents, v.category, v.image, v.stock, v.active, new Date().toISOString());
  ctx.status = 201;
  return { product: productOut(product) };
}

async function updateProduct(ctx) {
  requireRole(ctx.user, 'staff');
  const p = await get('SELECT * FROM products WHERE id = ?', idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Product not found.');
  const v = productValues(ctx.body, p);
  const product = await get(`UPDATE products SET name=?, description=?, price_cents=?, category=?, image=?, stock=?, active=? WHERE id=? RETURNING *`,
    v.name, v.description, v.priceCents, v.category, v.image, v.stock, v.active, p.id);
  return { product: productOut(product) };
}

async function deleteProduct(ctx) {
  requireRole(ctx.user, 'staff');
  const p = await get('SELECT * FROM products WHERE id = ?', idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Product not found.');
  await run('UPDATE products SET active = 0 WHERE id = ?', p.id);
  return { ok: true };
}

async function cartData(userId, tierValue) {
  const rows = await all(`SELECT c.product_id, c.qty, p.name, p.price_cents, p.image, p.stock
    FROM cart_items c JOIN products p ON p.id = c.product_id
    WHERE c.user_id = ? AND p.active = 1 ORDER BY p.name`, userId);
  const items = rows.map((i) => ({
    productId: i.product_id, name: i.name, priceCents: i.price_cents, image: i.image,
    qty: i.qty, stock: i.stock, lineTotalCents: i.price_cents * i.qty
  }));
  const subtotalCents = items.reduce((n, i) => n + i.lineTotalCents, 0);
  const tier = membershipTier(tierValue);
  const discountCents = membershipDiscount(subtotalCents, tierValue);
  return {
    items,
    count: items.reduce((n, i) => n + i.qty, 0),
    membership: tier,
    subtotalCents,
    discountCents,
    discountPercent: tier?.discountPercent || 0,
    totalCents: subtotalCents - discountCents
  };
}

async function getCart(ctx) {
  return cartData(ctx.user.id, ctx.user.membership_tier);
}

async function addToCart(ctx) {
  const productId = integer(ctx.body.productId, 'Product', { min: 1 });
  const qty = integer(ctx.body.qty ?? 1, 'Quantity', { min: 1, max: 99 });
  const p = await get('SELECT * FROM products WHERE id = ? AND active = 1', productId);
  if (!p) throw new ApiError(404, 'Product not found.');
  if (p.stock < 1) throw new ApiError(400, 'This product is out of stock.');
  const existing = await get('SELECT qty FROM cart_items WHERE user_id = ? AND product_id = ?', ctx.user.id, productId);
  const next = Math.min(p.stock, (existing?.qty || 0) + qty);
  await run(`INSERT INTO cart_items (user_id,product_id,qty) VALUES (?,?,?)
    ON CONFLICT(user_id,product_id) DO UPDATE SET qty = excluded.qty`, ctx.user.id, productId, next);
  return cartData(ctx.user.id, ctx.user.membership_tier);
}

async function updateCartItem(ctx) {
  const productId = integer(ctx.params.productId, 'Product', { min: 1 });
  const qty = integer(ctx.body.qty, 'Quantity', { min: 0, max: 99 });
  const item = await get('SELECT * FROM cart_items WHERE user_id = ? AND product_id = ?', ctx.user.id, productId);
  if (!item) throw new ApiError(404, 'This product is not in your cart.');
  if (qty === 0) {
    await run('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?', ctx.user.id, productId);
  } else {
    const p = await get('SELECT stock FROM products WHERE id = ?', productId);
    await run('UPDATE cart_items SET qty = ? WHERE user_id = ? AND product_id = ?',
      Math.min(qty, p?.stock ?? 0), ctx.user.id, productId);
  }
  return cartData(ctx.user.id, ctx.user.membership_tier);
}

async function removeCartItem(ctx) {
  const productId = integer(ctx.params.productId, 'Product', { min: 1 });
  await run('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?', ctx.user.id, productId);
  return cartData(ctx.user.id, ctx.user.membership_tier);
}

async function checkout(ctx) {
  const contactName = text(ctx.body.contactName, 'Contact name', { max: 100 });
  const contactPhone = optionalText(ctx.body.contactPhone, 'Phone', { max: 40 });
  const address = text(ctx.body.address, 'Delivery address', { max: 400 });
  const note = optionalText(ctx.body.note, 'Note', { max: 300 });
  const items = await all(`SELECT c.qty, p.id, p.name, p.price_cents, p.stock FROM cart_items c
    JOIN products p ON p.id = c.product_id WHERE c.user_id = ? AND p.active = 1`, ctx.user.id);
  if (items.length === 0) throw new ApiError(400, 'Your cart is empty.');
  for (const i of items) if (i.stock < i.qty) throw new ApiError(400, `Not enough stock for ${i.name}.`);
  const subtotal = items.reduce((n, i) => n + i.price_cents * i.qty, 0);
  const tier = membershipTier(ctx.user.membership_tier);
  const discountPercent = tier?.discountPercent || 0;
  const discount = membershipDiscount(subtotal, ctx.user.membership_tier);
  const total = subtotal - discount;

  const orderId = await tx(async (t) => {
    const order = await t.get(`INSERT INTO orders (user_id,status,total_cents,subtotal_cents,discount_cents,discount_percent,contact_name,contact_phone,address,note,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, ctx.user.id, 'pending', total, subtotal, discount, discountPercent, contactName, contactPhone, address, note, new Date().toISOString());
    for (const i of items) {
      await t.run('INSERT INTO order_items (order_id,product_id,name,unit_price_cents,qty) VALUES (?,?,?,?,?)',
        order.id, i.id, i.name, i.price_cents, i.qty);
      await t.run('UPDATE products SET stock = stock - ? WHERE id = ?', i.qty, i.id);
    }
    await t.run('DELETE FROM cart_items WHERE user_id = ?', ctx.user.id);
    return order.id;
  });

  ctx.status = 201;
  const o = await get('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?', orderId);
  const order = await orderOut(o);
  const itemsSummary = order.items.map((item) => `${item.qty}x ${item.name}`).join(', ');
  await sendTelegramAlert(`New order #${order.id}\nCustomer: ${order.userName}\nItems: ${itemsSummary}\nMember discount: ${order.discountPercent}%\nTotal: ${(order.totalCents / 100).toFixed(2)} ${process.env.CURRENCY || 'USD'}`);
  return { order };
}

async function listOrders(ctx) {
  const staff = ['staff', 'admin', 'owner', 'dev'].includes(ctx.user.role);
  const allOrders = staff && ctx.query.get('all') === '1';
  const rows = allOrders
    ? await all('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC LIMIT 200')
    : await all('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.user_id = ? ORDER BY o.id DESC', ctx.user.id);
  return { orders: await Promise.all(rows.map(orderOut)) };
}

async function getOrder(ctx) {
  const o = await get('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?', idParam(ctx.params.id));
  if (!o) throw new ApiError(404, 'Order not found.');
  const staff = ['staff', 'admin', 'owner', 'dev'].includes(ctx.user.role);
  if (o.user_id !== ctx.user.id && !staff) throw new ApiError(403, 'You cannot view this order.');
  return { order: await orderOut(o) };
}

async function updateOrderStatus(ctx) {
  requireRole(ctx.user, 'staff');
  const o = await get('SELECT * FROM orders WHERE id = ?', idParam(ctx.params.id));
  if (!o) throw new ApiError(404, 'Order not found.');
  const status = oneOf(ctx.body.status, 'Status', orderStatuses);
  if (o.status === 'cancelled' && status !== 'cancelled') throw new ApiError(400, 'Cancelled orders cannot be reopened.');
  if (status === 'cancelled' && o.status !== 'cancelled') {
    await tx(async (t) => {
      const items = await t.all('SELECT product_id, qty FROM order_items WHERE order_id = ? AND product_id IS NOT NULL', o.id);
      for (const i of items) await t.run('UPDATE products SET stock = stock + ? WHERE id = ?', i.qty, i.product_id);
      await t.run('UPDATE orders SET status = ? WHERE id = ?', status, o.id);
    });
  } else {
    await run('UPDATE orders SET status = ? WHERE id = ?', status, o.id);
  }
  const updated = await get('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?', o.id);
  if (o.status !== status) await sendTelegramAlert(`Order #${o.id} for ${updated.user_name} changed to ${status}.`);
  return { order: await orderOut(updated) };
}

export const shopRoutes = [
  route('GET', '/api/products', listProducts),
  route('GET', '/api/products/:id', getProduct),
  route('POST', '/api/products', createProduct, 'staff'),
  route('PATCH', '/api/products/:id', updateProduct, 'staff'),
  route('DELETE', '/api/products/:id', deleteProduct, 'staff'),
  route('GET', '/api/cart', getCart, 'user'),
  route('POST', '/api/cart', addToCart, 'user'),
  route('PATCH', '/api/cart/:productId', updateCartItem, 'user'),
  route('DELETE', '/api/cart/:productId', removeCartItem, 'user'),
  route('POST', '/api/orders', checkout, 'user'),
  route('GET', '/api/orders', listOrders, 'user'),
  route('GET', '/api/orders/:id', getOrder, 'user'),
  route('PATCH', '/api/orders/:id', updateOrderStatus, 'staff')
];
