import { all, get, run } from '../db.js';
import { ApiError, idParam, oneOf, requireRole, ROLE_RANK, route } from '../lib.js';

const userOut = (u) => ({
  id: u.id, username: u.username, email: u.email, role: u.role, status: u.status,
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
    if (ctx.user.role !== 'owner') throw new ApiError(403, 'Only the owner can change roles.');
    const role = oneOf(ctx.body.role, 'Role', ['user', 'staff', 'admin', 'owner']);
    if (target.id === ctx.user.id && role !== 'owner') throw new ApiError(400, 'You cannot remove your own owner role.');
    if (target.role === 'owner' && target.id !== ctx.user.id) throw new ApiError(403, 'You cannot change another owner.');
    await run('UPDATE users SET role = ? WHERE id = ?', role, target.id);
  }

  if (ctx.body.status !== undefined) {
    const status = oneOf(ctx.body.status, 'Status', ['active', 'blocked']);
    if (target.id === ctx.user.id) throw new ApiError(400, 'You cannot block your own account.');
    if (target.role === 'owner') throw new ApiError(403, 'The owner account cannot be blocked.');
    if (ctx.user.role !== 'owner' && ROLE_RANK[target.role] >= ROLE_RANK[ctx.user.role]) {
      throw new ApiError(403, 'You cannot block an account at or above your role.');
    }
    await run('UPDATE users SET status = ? WHERE id = ?', status, target.id);
    if (status === 'blocked') await run('DELETE FROM sessions WHERE user_id = ?', target.id);
  }

  return { user: userOut(await get('SELECT * FROM users WHERE id = ?', target.id)) };
}

export const adminRoutes = [
  route('GET', '/api/admin/stats', stats, 'staff'),
  route('GET', '/api/admin/users', listUsers, 'admin'),
  route('PATCH', '/api/admin/users/:id', updateUser, 'admin')
];
