import { all, get, run } from '../db.js';
import { ApiError, idParam, oneOf, password, rateLimit, requireRole, route } from '../lib.js';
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
  requireRole(ctx.user, 'admin');
  const name = username(ctx.body.username);
  const pw = password(ctx.body.password);
  const role = oneOf(ctx.body.role, 'Role', ['staff', 'admin', 'owner', 'dev']);

  const fullPrivilege = ['dev', 'owner', 'admin'].includes(ctx.user.role);
  if (!fullPrivilege) throw new ApiError(403, 'You cannot create privileged accounts.');

  const exists = await get('SELECT 1 FROM users WHERE username = ?', name);
  if (exists) throw new ApiError(409, 'That username is already registered.');

  const user = await get(`INSERT INTO users
    (username,email,password_hash,role,display_name,created_at)
    VALUES (?,?,?, ?,?,?) RETURNING *`,
  name, null, hashPassword(pw), role, name, new Date().toISOString());
  return { user: userOut(user) };
}

async function listUsers(ctx) {
  requireRole(ctx.user, 'admin');
  const q = String(ctx.query.get('q') || '').trim();
  const rows = q
    ? await all('SELECT * FROM users WHERE username ILIKE ? OR email ILIKE ? OR display_name ILIKE ? ORDER BY id LIMIT 300',
        `%${q}%`, `%${q}%`, `%${q}%`)
    : await all('SELECT * FROM users ORDER BY id LIMIT 300');
  return { users: rows.map(userOut) };
}

async function updateUser(ctx) {
  requireRole(ctx.user, 'admin');
  const target = await get('SELECT * FROM users WHERE id = ?', idParam(ctx.params.id));
  if (!target) throw new ApiError(404, 'User not found.');

  if (ctx.body.role !== undefined) {
    const role = oneOf(ctx.body.role, 'Role', ['user', 'staff', 'admin', 'owner', 'dev']);
    if (target.id === ctx.user.id) throw new ApiError(400, 'You cannot change your own role.');

    if (!['dev', 'owner', 'admin'].includes(ctx.user.role)) {
      throw new ApiError(403, 'You cannot assign roles.');
    }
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
    if (!['dev', 'owner', 'admin'].includes(ctx.user.role)) {
      throw new ApiError(403, 'You cannot change account status.');
    }
    await run('UPDATE users SET status = ? WHERE id = ?', status, target.id);
    if (status === 'blocked') await run('DELETE FROM sessions WHERE user_id = ?', target.id);
  }

  return { user: userOut(await get('SELECT * FROM users WHERE id = ?', target.id)) };
}

export const adminRoutes = [
  route('GET', '/api/admin/stats', stats, 'staff'),
  route('GET', '/api/admin/activity', activity, 'staff'),
  route('GET', '/api/admin/telegram', telegramStatus, 'staff'),
  route('POST', '/api/admin/telegram/test', sendTestTelegram, 'staff'),
  route('GET', '/api/admin/users', listUsers, 'admin'),
  route('POST', '/api/admin/users', provisionUser, 'admin'),
  route('PATCH', '/api/admin/users/:id', updateUser, 'admin')
];
