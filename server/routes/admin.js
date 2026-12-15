import { db } from '../db.js';
import { ApiError, idParam, oneOf, requireRole, ROLE_RANK, route } from '../lib.js';

const userOut = (u) => ({
  id: u.id, username: u.username, email: u.email, role: u.role, status: u.status,
  displayName: u.display_name, avatar: u.avatar, createdAt: u.created_at
});

function stats(ctx) {
  requireRole(ctx.user, 'staff');
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  return {
    stats: {
      users: count('users'),
      products: count('products'),
      pitches: count('pitches'),
      players: count('players'),
      teams: count('teams'),
      orders: count('orders'),
      pendingOrders: db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending'").get().n,
      bookings: count('bookings'),
      upcomingBookings: db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE date >= ? AND status != 'cancelled'")
        .get(new Date().toISOString().slice(0, 10)).n,
      revenueCents: db.prepare("SELECT COALESCE(SUM(total_cents),0) AS n FROM orders WHERE status != 'cancelled'").get().n
    }
  };
}

function listUsers(ctx) {
  requireRole(ctx.user, 'admin');
  const q = String(ctx.query.get('q') || '').trim();
  const rows = q
    ? db.prepare('SELECT * FROM users WHERE username LIKE ? OR email LIKE ? OR display_name LIKE ? ORDER BY id LIMIT 300')
        .all(`%${q}%`, `%${q}%`, `%${q}%`)
    : db.prepare('SELECT * FROM users ORDER BY id LIMIT 300').all();
  return { users: rows.map(userOut) };
}

function updateUser(ctx) {
  requireRole(ctx.user, 'admin');
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(idParam(ctx.params.id));
  if (!target) throw new ApiError(404, 'User not found.');

  if (ctx.body.role !== undefined) {
    if (ctx.user.role !== 'owner') throw new ApiError(403, 'Only the owner can change roles.');
    const role = oneOf(ctx.body.role, 'Role', ['user', 'staff', 'admin', 'owner']);
    if (target.id === ctx.user.id && role !== 'owner') throw new ApiError(400, 'You cannot remove your own owner role.');
    if (target.role === 'owner' && target.id !== ctx.user.id) throw new ApiError(403, 'You cannot change another owner.');
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, target.id);
  }

  if (ctx.body.status !== undefined) {
    const status = oneOf(ctx.body.status, 'Status', ['active', 'blocked']);
    if (target.id === ctx.user.id) throw new ApiError(400, 'You cannot block your own account.');
    if (target.role === 'owner') throw new ApiError(403, 'The owner account cannot be blocked.');
    if (ctx.user.role !== 'owner' && ROLE_RANK[target.role] >= ROLE_RANK[ctx.user.role]) {
      throw new ApiError(403, 'You cannot block an account at or above your role.');
    }
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, target.id);
    if (status === 'blocked') db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  }

  return { user: userOut(db.prepare('SELECT * FROM users WHERE id = ?').get(target.id)) };
}

export const adminRoutes = [
  route('GET', '/api/admin/stats', stats, 'staff'),
  route('GET', '/api/admin/users', listUsers, 'admin'),
  route('PATCH', '/api/admin/users/:id', updateUser, 'admin')
];
