import { all, get, run } from '../db.js';
import {
  ApiError, email, endSession, idParam, oneOf, optionalText, password, publicUser, rateLimit,
  route, selfUser, startSession, text
} from '../lib.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../security.js';
import { normalizePhone, requestOtp, verifyOtp } from '../otp.js';

export function username(value) {
  const out = text(value, 'Username', { min: 3, max: 30 });
  if (!/^[A-Za-z0-9_.-]+$/.test(out)) {
    throw new ApiError(400, 'Username may only use letters, numbers, dots, dashes and underscores.');
  }
  return out;
}

function profileAvatar(value, current) {
  if (value === undefined) return current;
  const avatar = optionalText(value, 'Avatar', { max: 700_000 });
  if (!avatar) return '';
  if (avatar === current) return current;
  if (avatar.startsWith('data:')) {
    if (!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)) {
      throw new ApiError(400, 'Upload a JPEG, PNG or WebP profile photo.');
    }
    return avatar;
  }
  throw new ApiError(400, 'Choose a profile photo to upload; image URLs are not accepted.');
}

async function register(ctx) {
  rateLimit(`register:${ctx.ip}`, 6, 60_000);
  const name = username(ctx.body.username);
  const identifier = String(ctx.body.email || ctx.body.phone || '').trim();
  if (!identifier) throw new ApiError(400, 'Provide either an email address or phone number.');
  const mail = identifier.includes('@') ? email(identifier) : null;
  const phone = !identifier.includes('@') ? normalizePhone(identifier) : null;
  const pw = password(ctx.body.password);
  const displayName = optionalText(ctx.body.displayName, 'Display name', { max: 50 }) || name;

  const exists = await get('SELECT 1 FROM users WHERE username = ? OR email = ? OR phone = ?', name, mail, phone);
  if (exists) throw new ApiError(409, 'That username, email or phone is already registered.');

  const user = await get(`INSERT INTO users (username,email,phone,password_hash,display_name,created_at)
    VALUES (?,?,?,?,?,?) RETURNING *`, name, mail, phone, hashPassword(pw), displayName, new Date().toISOString());
  await startSession(ctx.res, user.id);
  ctx.status = 201;
  return { user: selfUser(user) };
}

async function login(ctx) {
  rateLimit(`login:${ctx.ip}`, 10, 60_000);
  const name = text(ctx.body.emailOrUsername, 'Email, phone or username', { max: 120 }).toLowerCase();
  const pw = String(ctx.body.password ?? '');
  const normalizedPhone = name.startsWith('+') ? normalizePhone(name) : null;
  const user = await get('SELECT * FROM users WHERE email = ? OR phone = ? OR username = ?', name, normalizedPhone, name);
  if (!user || !verifyPassword(pw, user.password_hash)) throw new ApiError(401, 'Incorrect email/username or password.');
  if (user.status !== 'active') throw new ApiError(403, 'This account is blocked. Please contact the club.');
  await startSession(ctx.res, user.id);
  return { user: selfUser(user) };
}

async function logout(ctx) {
  await endSession(ctx.req, ctx.res);
  return { ok: true };
}

async function me(ctx) {
  const user = await get('SELECT * FROM users WHERE id = ?', ctx.user.id);
  return { user: selfUser(user) };
}

async function forgotPassword(ctx) {
  rateLimit(`forgot:${ctx.ip}`, 5, 60_000);
  const identifier = String(ctx.body.identifier || ctx.body.email || ctx.body.phone || '').trim();
  if (!identifier) throw new ApiError(400, 'Provide an email address or phone number.');

  if (identifier.startsWith('+')) {
    const phone = normalizePhone(identifier);
    const user = await get('SELECT * FROM users WHERE phone = ? AND phone_verified_at IS NOT NULL', phone);
    if (!user || user.status !== 'active') {
      return { recoveryMethod: 'phone', phone, message: 'If this phone is registered and verified, an SMS code has been sent.' };
    }
    const otp = await requestOtp({ phone, purpose: 'recovery', userId: user.id });
    return { recoveryMethod: 'phone', phone, ...otp };
  }

  const mail = email(identifier);
  const user = await get('SELECT * FROM users WHERE email = ?', mail);
  const message = 'If that email is registered, a recovery link has been created.';
  if (!user) return { recoveryMethod: 'email', message };

  const token = randomToken();
  const expires = new Date(Date.now() + 30 * 60_000).toISOString();
  await run('INSERT INTO password_resets (token_hash,user_id,expires_at) VALUES (?,?,?)', sha256(token), user.id, expires);
  console.log(`[recovery] ${user.email}: /#/reset?token=${token}`);
  const dev = process.env.NODE_ENV !== 'production';
  return { recoveryMethod: 'email', message, ...(dev ? { resetToken: token } : {}) };
}

async function resetPassword(ctx) {
  rateLimit(`reset:${ctx.ip}`, 10, 60_000);
  const token = text(ctx.body.token, 'Recovery token', { max: 300 });
  const pw = password(ctx.body.password);
  const now = new Date().toISOString();
  const row = await get(`SELECT * FROM password_resets
    WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`, sha256(token), now);
  if (!row) throw new ApiError(400, 'This recovery link is invalid or has expired.');

  await run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(pw), row.user_id);
  await run('UPDATE password_resets SET used_at = ? WHERE token_hash = ?', now, sha256(token));
  await run('DELETE FROM sessions WHERE user_id = ?', row.user_id);
  return { message: 'Password updated. You can sign in now.' };
}

async function changePassword(ctx) {
  rateLimit(`change-password:${ctx.user.id}`, 10, 60_000);
  const current = String(ctx.body.currentPassword ?? '');
  const next = password(ctx.body.newPassword, 'New password');
  if (!verifyPassword(current, ctx.user.password_hash)) throw new ApiError(400, 'Current password is incorrect.');
  if (current === next) throw new ApiError(400, 'Please choose a different password.');

  await run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(next), ctx.user.id);
  await run('DELETE FROM sessions WHERE user_id = ?', ctx.user.id);
  await startSession(ctx.res, ctx.user.id);
  return { ok: true };
}

async function updateProfile(ctx) {
  const u = ctx.user;
  const b = ctx.body;
  const displayName = b.displayName !== undefined ? text(b.displayName, 'Display name', { max: 50 }) : u.display_name;
  const bio = b.bio !== undefined ? optionalText(b.bio, 'Bio', { max: 300 }) : u.bio;
  const avatar = profileAvatar(b.avatar, u.avatar);
  const favoriteClub = b.favoriteClub !== undefined ? optionalText(b.favoriteClub, 'Favourite club', { max: 80 }) : u.favorite_club;
  const facebook = b.facebook !== undefined ? optionalText(b.facebook, 'Facebook', { max: 100 }) : u.facebook;
  const tiktok = b.tiktok !== undefined ? optionalText(b.tiktok, 'TikTok', { max: 100 }) : u.tiktok;
  const telegram = b.telegram !== undefined ? optionalText(b.telegram, 'Telegram', { max: 100 }) : u.telegram;

  await run(`UPDATE users SET display_name = ?, bio = ?, avatar = ?, favorite_club = ?,
    facebook = ?, tiktok = ?, telegram = ? WHERE id = ?`,
  displayName, bio, avatar, favoriteClub, facebook, tiktok, telegram, u.id);
  return { user: selfUser(await get('SELECT * FROM users WHERE id = ?', u.id)) };
}

async function getUser(ctx) {
  const u = await get("SELECT * FROM users WHERE id = ? AND status = 'active'", idParam(ctx.params.id));
  if (!u) throw new ApiError(404, 'User not found.');
  const teams = await all(`SELECT t.id, t.name, t.logo, m.role FROM team_members m
    JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? ORDER BY t.name`, u.id);
  return { user: publicUser(u), teams };
}

async function otpRequest(ctx) {
  const purpose = oneOf(ctx.body.purpose, 'Purpose', ['login', 'recovery']);
  const phone = normalizePhone(ctx.body.phone);
  const user = await get('SELECT * FROM users WHERE phone = ? AND phone_verified_at IS NOT NULL', phone);
  if (!user || user.status !== 'active') {
    return { message: 'If the number is linked to an account, a code has been sent.' };
  }
  return requestOtp({ phone, purpose, userId: user.id });
}

async function otpVerify(ctx) {
  const purpose = oneOf(ctx.body.purpose, 'Purpose', ['login', 'recovery']);
  const { phone } = await verifyOtp({ phone: ctx.body.phone, purpose, code: ctx.body.code });
  const user = await get('SELECT * FROM users WHERE phone = ? AND phone_verified_at IS NOT NULL', phone);
  if (!user) throw new ApiError(400, 'This phone is not linked to an account.');
  if (user.status !== 'active') throw new ApiError(403, 'This account is blocked. Please contact the club.');

  if (purpose === 'login') {
    await startSession(ctx.res, user.id);
    return { user: selfUser(user) };
  }
  const newPassword = password(ctx.body.newPassword, 'New password');
  await run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(newPassword), user.id);
  await run('DELETE FROM sessions WHERE user_id = ?', user.id);
  return { message: 'Password updated. You can sign in now.' };
}

async function phoneRequest(ctx) {
  const phone = normalizePhone(ctx.body.phone);
  const taken = await get('SELECT 1 FROM users WHERE phone = ? AND id != ?', phone, ctx.user.id);
  if (taken) throw new ApiError(409, 'This phone number is already used by another account.');
  return requestOtp({ phone, purpose: 'verify', userId: ctx.user.id });
}

async function phoneVerify(ctx) {
  const { phone } = await verifyOtp({ phone: ctx.body.phone, purpose: 'verify', code: ctx.body.code });
  const taken = await get('SELECT 1 FROM users WHERE phone = ? AND id != ?', phone, ctx.user.id);
  if (taken) throw new ApiError(409, 'This phone number is already used by another account.');
  await run('UPDATE users SET phone = ?, phone_verified_at = ? WHERE id = ?', phone, new Date().toISOString(), ctx.user.id);
  return { user: selfUser(await get('SELECT * FROM users WHERE id = ?', ctx.user.id)) };
}

export const authRoutes = [
  route('POST', '/api/auth/register', register),
  route('POST', '/api/auth/login', login),
  route('POST', '/api/auth/logout', logout),
  route('GET', '/api/auth/me', me, 'user'),
  route('POST', '/api/auth/forgot-password', forgotPassword),
  route('POST', '/api/auth/reset-password', resetPassword),
  route('POST', '/api/auth/change-password', changePassword, 'user'),
  route('POST', '/api/auth/otp/request', otpRequest),
  route('POST', '/api/auth/otp/verify', otpVerify),
  route('POST', '/api/auth/phone/request', phoneRequest, 'user'),
  route('POST', '/api/auth/phone/verify', phoneVerify, 'user'),
  route('PATCH', '/api/me', updateProfile, 'user'),
  route('GET', '/api/users/:id', getUser)
];
