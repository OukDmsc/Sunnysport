import { all, get, run } from '../db.js';
import { ApiError, idParam, oneOf, password, rateLimit, requireAnyRole, requireRole, route } from '../lib.js';
import { MEMBERSHIP_TIERS, membershipTier } from '../membership.js';
import { hashPassword } from '../security.js';
import { sendTelegramAlert, telegramConfigured } from '../telegram.js';
import { username } from './auth.js';

const userOut = (u) => ({
  id: u.id, username: u.username, email: u.email, role: u.role, status: u.status,
  membership: membershipTier(u.membership_tier),
  displayName: u.display_name, avatar: u.avatar, createdAt: u.created_at
});

async function stats(ctx) {
  requireRole(ctx.user, 'staff');
  const count = async (table) => (await get(`SELECT COUNT(*) AS n FROM ${table}`)).n;
  return {
    stats: {
      users: await count('users'),
      products: await count('products'),
      pitches: await count('pitches'),
      players: await count('players'),
      teams: await count('teams'),
      orders: await count('orders'),
      pendingOrders: (await get("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending'")).n,
      bookings: await count('bookings'),
      upcomingBookings: (await get("SELECT COUNT(*) AS n FROM bookings WHERE date >= ? AND status != 'cancelled'",
        new Date().toISOString().slice(0, 10))).n,
      revenueCents: (await get("SELECT COALESCE(SUM(total_cents),0) AS n FROM orders WHERE status != 'cancelled'")).n
    }
  };
}

async function activity(ctx) {
  requireRole(ctx.user, 'staff');
  const [orders, bookings] = await Promise.all([
    all(`SELECT o.id, o.status, o.total_cents, o.created_at, u.display_name AS user_name
      FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.created_at DESC LIMIT 10`),
    all(`SELECT b.id, b.status, b.date, b.start_hour, b.hours, b.created_at,
        p.name AS pitch_name, u.display_name AS user_name
      FROM bookings b JOIN pitches p ON p.id = b.pitch_id JOIN users u ON u.id = b.user_id
      ORDER BY b.created_at DESC LIMIT 10`)
  ]);
  const items = [
    ...orders.map((order) => ({
      id: `order-${order.id}`, kind: 'Order', reference: `#${order.id}`,
      person: order.user_name, totalCents: order.total_cents,
      status: order.status, createdAt: order.created_at
    })),
    ...bookings.map((booking) => ({
      id: `booking-${booking.id}`, kind: 'Booking', reference: `#${booking.id}`,
      person: booking.user_name, pitchName: booking.pitch_name,
      date: booking.date, startHour: booking.start_hour, hours: booking.hours,
      status: booking.status, createdAt: booking.created_at
    }))
  ];
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { activity: items.slice(0, 12) };
}

function telegramStatus(ctx) {
  requireRole(ctx.user, 'staff');
  return { configured: telegramConfigured() };
}

async function sendTestTelegram(ctx) {
  requireRole(ctx.user, 'staff');
  rateLimit(`telegram-test:${ctx.user.id}`, 3, 5 * 60_000);
  if (!telegramConfigured()) throw new ApiError(503, 'Telegram alerts are not configured.');
  const sent = await sendTelegramAlert('Sunny Sport Club: Telegram alerts are working.');
  if (!sent) throw new ApiError(502, 'Telegram could not deliver the test alert.');
  return { ok: true };
}

async function provisionUser(ctx) {
  requireAnyRole(ctx.user, ['admin', 'owner']);
  const name = username(ctx.body.username);
  const pw = password(ctx.body.password);
  const role = oneOf(ctx.body.role, 'Role', ['staff', 'admin', 'owner', 'dev']);

  const allowedRoles = ctx.user.role === 'owner' ? ['staff', 'admin', 'owner', 'dev'] : ['staff'];
  if (!allowedRoles.includes(role)) throw new ApiError(403, 'You cannot create an account with that role.');

  const exists = await get('SELECT 1 FROM users WHERE username = ?', name);
  if (exists) throw new ApiError(409, 'That username is already registered.');

  const user = await get(`INSERT INTO users
    (username,email,password_hash,role,display_name,created_at)
    VALUES (?,?,?, ?,?,?) RETURNING *`,
  name, null, hashPassword(pw), role, name, new Date().toISOString());
  return { user: userOut(user) };
}

async function listUsers(ctx) {
  requireAnyRole(ctx.user, ['admin', 'owner', 'dev']);
  const q = String(ctx.query.get('q') || '').trim();
  const rows = q
    ? ctx.user.role === 'dev'
      ? await all('SELECT * FROM users WHERE username ILIKE ? OR display_name ILIKE ? ORDER BY id LIMIT 300', `%${q}%`, `%${q}%`)
      : await all('SELECT * FROM users WHERE username ILIKE ? OR email ILIKE ? OR display_name ILIKE ? ORDER BY id LIMIT 300',
          `%${q}%`, `%${q}%`, `%${q}%`)
    : await all('SELECT * FROM users ORDER BY id LIMIT 300');
  const users = ctx.user.role === 'dev'
    ? rows.map((user) => ({
        id: user.id, username: user.username, displayName: user.display_name,
        role: user.role, status: user.status, membership: membershipTier(user.membership_tier),
        createdAt: user.created_at
      }))
    : rows.map(userOut);
  return { users };
}

async function updateUser(ctx) {
  requireAnyRole(ctx.user, ['admin', 'owner', 'dev']);
  if (ctx.user.role === 'dev' && Object.keys(ctx.body).some((key) => !['role', 'membershipTier'].includes(key))) {
    throw new ApiError(403, 'Developers can only change roles and membership tiers.');
  }
  const target = await get('SELECT * FROM users WHERE id = ?', idParam(ctx.params.id));
  if (!target) throw new ApiError(404, 'User not found.');

  if (ctx.body.role !== undefined) {
    const role = oneOf(ctx.body.role, 'Role', ['user', 'staff', 'admin', 'owner', 'dev']);
    if (target.id === ctx.user.id) throw new ApiError(400, 'You cannot change your own role.');

    const permittedRoles = ['user', 'staff', 'admin', 'owner', 'dev'];
    if (!permittedRoles.includes(role)) throw new ApiError(403, 'You cannot assign that role.');
    await run('UPDATE users SET role = ? WHERE id = ?', role, target.id);
  }

  if (ctx.body.membershipTier !== undefined) {
    if (target.id === ctx.user.id) throw new ApiError(400, 'You can only assign a membership tier to another account.');
    const tier = oneOf(ctx.body.membershipTier, 'Membership tier', ['none', ...MEMBERSHIP_TIERS.map((item) => item.id)]);
    await run('UPDATE users SET membership_tier = ? WHERE id = ?', tier, target.id);
  }

  if (ctx.body.status !== undefined) {
    const status = oneOf(ctx.body.status, 'Status', ['active', 'blocked']);
    if (target.id === ctx.user.id) throw new ApiError(400, 'You cannot block your own account.');
    if (ctx.user.role === 'admin' && !['user', 'staff'].includes(target.role)) {
      throw new ApiError(403, 'Admins can only change User or Staff accounts.');
    }
    await run('UPDATE users SET status = ? WHERE id = ?', status, target.id);
    if (status === 'blocked') await run('DELETE FROM sessions WHERE user_id = ?', target.id);
  }

  const updated = await get('SELECT * FROM users WHERE id = ?', target.id);
  return {
    user: ctx.user.role === 'dev'
      ? {
          id: updated.id, username: updated.username, displayName: updated.display_name,
          role: updated.role, status: updated.status, membership: membershipTier(updated.membership_tier),
          createdAt: updated.created_at
        }
      : userOut(updated)
  };
}

export const adminRoutes = [
  route('GET', '/api/admin/stats', stats, 'staff'),
  route('GET', '/api/admin/activity', activity, 'staff'),
  route('GET', '/api/admin/telegram', telegramStatus, 'staff'),
  route('POST', '/api/admin/telegram/test', sendTestTelegram, 'staff'),
  route('GET', '/api/admin/users', listUsers),
  route('POST', '/api/admin/users', provisionUser),
  route('PATCH', '/api/admin/users/:id', updateUser)
];
