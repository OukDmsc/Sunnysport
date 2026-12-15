import { db } from '../db.js';
import {
  ApiError, email, endSession, idParam, optionalText, password, publicUser, rateLimit,
  route, selfUser, startSession, text
} from '../lib.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../security.js';

function username(value) {
  const out = text(value, 'Username', { min: 3, max: 30 });
  if (!/^[A-Za-z0-9_.-]+$/.test(out)) {
    throw new ApiError(400, 'Username may only use letters, numbers, dots, dashes and underscores.');
  }
  return out;
}

function register(ctx) {
  rateLimit(`register:${ctx.ip}`, 6, 60_000);
  const name = username(ctx.body.username);
  const mail = email(ctx.body.email);
  const pw = password(ctx.body.password);
  const displayName = optionalText(ctx.body.displayName, 'Display name', { max: 50 }) || name;

  const exists = db.prepare('SELECT 1 FROM users WHERE username = ? OR email = ?').get(name, mail);
  if (exists) throw new ApiError(409, 'That username or email is already registered.');

  const info = db.prepare(`INSERT INTO users (username,email,password_hash,display_name,created_at)
    VALUES (?,?,?,?,?)`).run(name, mail, hashPassword(pw), displayName, new Date().toISOString());
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
  startSession(ctx.res, user.id);
  ctx.status = 201;
  return { user: selfUser(user) };
}

function login(ctx) {
  rateLimit(`login:${ctx.ip}`, 10, 60_000);
  const name = text(ctx.body.emailOrUsername, 'Email or username', { max: 120 }).toLowerCase();
  const pw = String(ctx.body.password ?? '');
  const user = db.prepare('SELECT * FROM users WHERE email = ? OR username = ?').get(name, name);
  if (!user || !verifyPassword(pw, user.password_hash)) throw new ApiError(401, 'Incorrect email/username or password.');
  if (user.status !== 'active') throw new ApiError(403, 'This account is blocked. Please contact the club.');
  startSession(ctx.res, user.id);
  return { user: selfUser(user) };
}

function logout(ctx) {
  endSession(ctx.req, ctx.res);
  return { ok: true };
}

function me(ctx) {
  return { user: selfUser(ctx.user) };
}

function forgotPassword(ctx) {
  rateLimit(`forgot:${ctx.ip}`, 5, 60_000);
  const mail = email(ctx.body.email);
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(mail);
  const message = 'If that email is registered, a recovery link has been created.';
  if (!user) return { message };

  const token = randomToken();
  const expires = new Date(Date.now() + 30 * 60_000).toISOString();
  db.prepare('INSERT INTO password_resets (token_hash,user_id,expires_at) VALUES (?,?,?)')
    .run(sha256(token), user.id, expires);
  console.log(`[recovery] ${user.email}: /#/reset?token=${token}`);
  const dev = process.env.NODE_ENV !== 'production';
  return { message, ...(dev ? { resetToken: token } : {}) };
}

function resetPassword(ctx) {
  rateLimit(`reset:${ctx.ip}`, 10, 60_000);
  const token = text(ctx.body.token, 'Recovery token', { max: 300 });
  const pw = password(ctx.body.password);
  const now = new Date().toISOString();
  const row = db.prepare(`SELECT * FROM password_resets
    WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`).get(sha256(token), now);
  if (!row) throw new ApiError(400, 'This recovery link is invalid or has expired.');

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(pw), row.user_id);
  db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(now, sha256(token));
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
  return { message: 'Password updated. You can sign in now.' };
}

function changePassword(ctx) {
  rateLimit(`change-password:${ctx.user.id}`, 10, 60_000);
  const current = String(ctx.body.currentPassword ?? '');
  const next = password(ctx.body.newPassword, 'New password');
  if (!verifyPassword(current, ctx.user.password_hash)) throw new ApiError(400, 'Current password is incorrect.');
  if (current === next) throw new ApiError(400, 'Please choose a different password.');

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), ctx.user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(ctx.user.id);
  startSession(ctx.res, ctx.user.id);
  return { ok: true };
}

function updateProfile(ctx) {
  const u = ctx.user;
  const b = ctx.body;
  const displayName = b.displayName !== undefined ? text(b.displayName, 'Display name', { max: 50 }) : u.display_name;
  const bio = b.bio !== undefined ? optionalText(b.bio, 'Bio', { max: 300 }) : u.bio;
  const avatar = b.avatar !== undefined ? optionalText(b.avatar, 'Avatar', { max: 500 }) : u.avatar;
  const favoriteClub = b.favoriteClub !== undefined ? optionalText(b.favoriteClub, 'Favourite club', { max: 80 }) : u.favorite_club;
  const facebook = b.facebook !== undefined ? optionalText(b.facebook, 'Facebook', { max: 100 }) : u.facebook;
  const tiktok = b.tiktok !== undefined ? optionalText(b.tiktok, 'TikTok', { max: 100 }) : u.tiktok;
  const telegram = b.telegram !== undefined ? optionalText(b.telegram, 'Telegram', { max: 100 }) : u.telegram;

  db.prepare(`UPDATE users SET display_name = ?, bio = ?, avatar = ?, favorite_club = ?,
    facebook = ?, tiktok = ?, telegram = ? WHERE id = ?`)
    .run(displayName, bio, avatar, favoriteClub, facebook, tiktok, telegram, u.id);
  return { user: selfUser(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)) };
}

function getUser(ctx) {
  const u = db.prepare("SELECT * FROM users WHERE id = ? AND status = 'active'").get(idParam(ctx.params.id));
  if (!u) throw new ApiError(404, 'User not found.');
  const teams = db.prepare(`SELECT t.id, t.name, t.logo, m.role FROM team_members m
    JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? ORDER BY t.name`).all(u.id);
  return { user: publicUser(u), teams };
}

export const authRoutes = [
  route('POST', '/api/auth/register', register),
  route('POST', '/api/auth/login', login),
  route('POST', '/api/auth/logout', logout),
  route('GET', '/api/auth/me', me, 'user'),
  route('POST', '/api/auth/forgot-password', forgotPassword),
  route('POST', '/api/auth/reset-password', resetPassword),
  route('POST', '/api/auth/change-password', changePassword, 'user'),
  route('PATCH', '/api/me', updateProfile, 'user'),
  route('GET', '/api/users/:id', getUser)
];
