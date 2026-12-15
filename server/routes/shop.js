import { db } from '../db.js';
import {
  ApiError, idParam, integer, oneOf, optionalText, requireRole, route, text
} from '../lib.js';

const productOut = (p) => ({
  id: p.id, name: p.name, description: p.description, priceCents: p.price_cents,
  category: p.category, image: p.image, stock: p.stock, active: !!p.active, createdAt: p.created_at
});

const orderStatuses = ['pending', 'paid', 'shipped', 'completed', 'cancelled'];

function orderItems(orderId) {
  return db.prepare('SELECT product_id, name, unit_price_cents, qty FROM order_items WHERE order_id = ? ORDER BY id')
    .all(orderId)
    .map((i) => ({
      productId: i.product_id, name: i.name, unitPriceCents: i.unit_price_cents, qty: i.qty,
      lineTotalCents: i.unit_price_cents * i.qty
    }));
}

function orderOut(o) {
  return {
    id: o.id, userId: o.user_id, userName: o.user_name || null, status: o.status,
    totalCents: o.total_cents, contactName: o.contact_name, contactPhone: o.contact_phone,
    address: o.address, note: o.note, createdAt: o.created_at, items: orderItems(o.id)
  };
}

function productValues(body, existing = null) {
  const base = existing ?? { name: '', description: '', price_cents: 0, category: 'Gear', image: '', stock: 0, active: 1 };
  return {
    name: body.name !== undefined ? text(body.name, 'Product name', { max: 120 }) : base.name,
    description: body.description !== undefined ? optionalText(body.description, 'Description', { max: 1000 }) : base.description,
    priceCents: body.priceCents !== undefined ? integer(body.priceCents, 'Price', { max: 100_000_000 }) : base.price_cents,
    category: body.category !== undefined ? text(body.category, 'Category', { max: 40 }) : base.category,
    image: body.image !== undefined ? optionalText(body.image, 'Image', { max: 500 }) : base.image,
    stock: body.stock !== undefined ? integer(body.stock, 'Stock', { max: 100_000 }) : base.stock,
    active: body.active !== undefined ? (body.active ? 1 : 0) : base.active
  };
}

function listProducts(ctx) {
  const q = String(ctx.query.get('q') || '').trim();
  const category = String(ctx.query.get('category') || '').trim();
  const staff = ctx.user && ['staff', 'admin', 'owner'].includes(ctx.user.role);
  const includeInactive = staff && ctx.query.get('all') === '1';
  const where = [];
  const args = [];
  if (!includeInactive) where.push('active = 1');
  if (q) { where.push('(name LIKE ? OR description LIKE ? OR category LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (category) { where.push('category = ?'); args.push(category); }
  const rows = db.prepare(`SELECT * FROM products ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY active DESC, name`).all(...args);
  const categories = [...new Set(db.prepare('SELECT DISTINCT category FROM products WHERE active = 1 ORDER BY category').all().map((r) => r.category))];
  return { products: rows.map(productOut), categories };
}

function getProduct(ctx) {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Product not found.');
  return { product: productOut(p) };
}

function createProduct(ctx) {
  requireRole(ctx.user, 'staff');
  const v = productValues(ctx.body);
  const info = db.prepare(`INSERT INTO products (name,description,price_cents,category,image,stock,active,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(v.name, v.description, v.priceCents, v.category, v.image, v.stock, v.active, new Date().toISOString());
  ctx.status = 201;
  return { product: productOut(db.prepare('SELECT * FROM products WHERE id = ?').get(Number(info.lastInsertRowid))) };
}

function updateProduct(ctx) {
  requireRole(ctx.user, 'staff');
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Product not found.');
  const v = productValues(ctx.body, p);
  db.prepare(`UPDATE products SET name=?, description=?, price_cents=?, category=?, image=?, stock=?, active=? WHERE id=?`)
    .run(v.name, v.description, v.priceCents, v.category, v.image, v.stock, v.active, p.id);
  return { product: productOut(db.prepare('SELECT * FROM products WHERE id = ?').get(p.id)) };
}

function deleteProduct(ctx) {
  requireRole(ctx.user, 'staff');
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Product not found.');
  db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(p.id);
  return { ok: true };
}

function cartData(userId) {
  const items = db.prepare(`SELECT c.product_id, c.qty, p.name, p.price_cents, p.image, p.stock
    FROM cart_items c JOIN products p ON p.id = c.product_id
    WHERE c.user_id = ? AND p.active = 1 ORDER BY p.name`).all(userId).map((i) => ({
    productId: i.product_id, name: i.name, priceCents: i.price_cents, image: i.image,
    qty: i.qty, stock: i.stock, lineTotalCents: i.price_cents * i.qty
  }));
  return {
    items,
    count: items.reduce((n, i) => n + i.qty, 0),
    totalCents: items.reduce((n, i) => n + i.lineTotalCents, 0)
  };
}

function getCart(ctx) {
  return cartData(ctx.user.id);
}

function addToCart(ctx) {
  const productId = integer(ctx.body.productId, 'Product', { min: 1 });
  const qty = integer(ctx.body.qty ?? 1, 'Quantity', { min: 1, max: 99 });
  const p = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(productId);
  if (!p) throw new ApiError(404, 'Product not found.');
  if (p.stock < 1) throw new ApiError(400, 'This product is out of stock.');
  const existing = db.prepare('SELECT qty FROM cart_items WHERE user_id = ? AND product_id = ?').get(ctx.user.id, productId);
  const next = Math.min(p.stock, (existing?.qty || 0) + qty);
  db.prepare(`INSERT INTO cart_items (user_id,product_id,qty) VALUES (?,?,?)
    ON CONFLICT(user_id,product_id) DO UPDATE SET qty = excluded.qty`).run(ctx.user.id, productId, next);
  return cartData(ctx.user.id);
}

function updateCartItem(ctx) {
  const productId = integer(ctx.params.productId, 'Product', { min: 1 });
  const qty = integer(ctx.body.qty, 'Quantity', { min: 0, max: 99 });
  const item = db.prepare('SELECT * FROM cart_items WHERE user_id = ? AND product_id = ?').get(ctx.user.id, productId);
  if (!item) throw new ApiError(404, 'This product is not in your cart.');
  if (qty === 0) {
    db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(ctx.user.id, productId);
  } else {
    const p = db.prepare('SELECT stock FROM products WHERE id = ?').get(productId);
    db.prepare('UPDATE cart_items SET qty = ? WHERE user_id = ? AND product_id = ?')
      .run(Math.min(qty, p?.stock ?? 0), ctx.user.id, productId);
  }
  return cartData(ctx.user.id);
}

function removeCartItem(ctx) {
  const productId = integer(ctx.params.productId, 'Product', { min: 1 });
  db.prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?').run(ctx.user.id, productId);
  return cartData(ctx.user.id);
}

function checkout(ctx) {
  const contactName = text(ctx.body.contactName, 'Contact name', { max: 100 });
  const contactPhone = optionalText(ctx.body.contactPhone, 'Phone', { max: 40 });
  const address = text(ctx.body.address, 'Delivery address', { max: 400 });
  const note = optionalText(ctx.body.note, 'Note', { max: 300 });
  const items = db.prepare(`SELECT c.qty, p.id, p.name, p.price_cents, p.stock FROM cart_items c
    JOIN products p ON p.id = c.product_id WHERE c.user_id = ? AND p.active = 1`).all(ctx.user.id);
  if (items.length === 0) throw new ApiError(400, 'Your cart is empty.');
  for (const i of items) if (i.stock < i.qty) throw new ApiError(400, `Not enough stock for ${i.name}.`);
  const total = items.reduce((n, i) => n + i.price_cents * i.qty, 0);
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    const info = db.prepare(`INSERT INTO orders (user_id,status,total_cents,contact_name,contact_phone,address,note,created_at)
      VALUES (?,?,?,?,?,?,?,?)`).run(ctx.user.id, 'pending', total, contactName, contactPhone, address, note, now);
    const orderId = Number(info.lastInsertRowid);
    const addItem = db.prepare('INSERT INTO order_items (order_id,product_id,name,unit_price_cents,qty) VALUES (?,?,?,?,?)');
    const decStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
    for (const i of items) {
      addItem.run(orderId, i.id, i.name, i.price_cents, i.qty);
      decStock.run(i.qty, i.id);
    }
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(ctx.user.id);
    db.exec('COMMIT');
    ctx.status = 201;
    return { order: orderOut(db.prepare('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(orderId)) };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function listOrders(ctx) {
  const staff = ['staff', 'admin', 'owner'].includes(ctx.user.role);
  const all = staff && ctx.query.get('all') === '1';
  const rows = all
    ? db.prepare('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC LIMIT 200').all()
    : db.prepare('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.user_id = ? ORDER BY o.id DESC').all(ctx.user.id);
  return { orders: rows.map(orderOut) };
}

function getOrder(ctx) {
  const o = db.prepare('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(idParam(ctx.params.id));
  if (!o) throw new ApiError(404, 'Order not found.');
  const staff = ['staff', 'admin', 'owner'].includes(ctx.user.role);
  if (o.user_id !== ctx.user.id && !staff) throw new ApiError(403, 'You cannot view this order.');
  return { order: orderOut(o) };
}

function updateOrderStatus(ctx) {
  requireRole(ctx.user, 'staff');
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(idParam(ctx.params.id));
  if (!o) throw new ApiError(404, 'Order not found.');
  const status = oneOf(ctx.body.status, 'Status', orderStatuses);
  if (o.status === 'cancelled' && status !== 'cancelled') throw new ApiError(400, 'Cancelled orders cannot be reopened.');
  if (status === 'cancelled' && o.status !== 'cancelled') {
    db.exec('BEGIN');
    try {
      for (const i of db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ? AND product_id IS NOT NULL').all(o.id)) {
        db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(i.qty, i.product_id);
      }
      db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, o.id);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
  } else {
    db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, o.id);
  }
  return { order: orderOut(db.prepare('SELECT o.*, u.display_name AS user_name FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?').get(o.id)) };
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
