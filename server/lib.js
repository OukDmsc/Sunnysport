import { get, run } from './db.js';
import { bookingTotal, CLUB_HOURS, formatHour } from './pricing.js';
import { membershipTier as membershipTierInfo } from './membership.js';
import { randomToken, sha256 } from './security.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const SESSION_COOKIE = 'sunny_session';
export const SESSION_DAYS = 30;
export const ROLE_RANK = { user: 0, staff: 1, admin: 2, dev: 2, owner: 3 };

export const route = (method, path, handler, auth = null) => ({
  method,
  segments: path.split('/').filter(Boolean),
  handler,
  auth
});

export function matchRoute(routes, method, parts) {
  for (const rt of routes) {
    if (rt.method !== method || rt.segments.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      const seg = rt.segments[i];
      if (seg.startsWith(':')) params[seg.slice(1)] = decodeURIComponent(parts[i]);
      else if (seg !== parts[i]) { ok = false; break; }
    }
    if (ok) return { route: rt, params };
  }
  return null;
}

export function text(value, field, { min = 1, max = 200, required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new ApiError(400, `${field} is required.`);
    return '';
  }
  const out = String(value).trim();
  if (out.length < min) throw new ApiError(400, `${field} must be at least ${min} characters.`);
  if (out.length > max) throw new ApiError(400, `${field} must be at most ${max} characters.`);
  return out;
}

export const optionalText = (value, field, opts = {}) => text(value, field, { ...opts, required: false });

export function email(value) {
  const out = text(value, 'Email', { max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out)) throw new ApiError(400, 'Please enter a valid email address.');
  return out;
}

export function password(value, field = 'Password') {
  const out = String(value ?? '');
  if (out.length < 8) throw new ApiError(400, `${field} must be at least 8 characters.`);
  if (out.length > 200) throw new ApiError(400, `${field} is too long.`);
  return out;
}

export function integer(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new ApiError(400, `${field} must be a whole number between ${min} and ${max}.`);
  return n;
}

export function oneOf(value, field, allowed) {
  const out = String(value ?? '');
  if (!allowed.includes(out)) throw new ApiError(400, `${field} must be one of: ${allowed.join(', ')}.`);
  return out;
}

export function idParam(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new ApiError(404, 'Not found.');
  return n;
}

const hits = new Map();
export function rateLimit(key, limit = 20, windowMs = 60_000) {
  if (process.env.DISABLE_RATE_LIMIT === '1') return;
  const now = Date.now();
  let entry = hits.get(key);
  if (!entry || entry.reset <= now) {
    entry = { count: 0, reset: now + windowMs };
    hits.set(key, entry);
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }
  entry.count++;
  if (entry.count > limit) throw new ApiError(429, 'Too many attempts. Please wait a minute and try again.');
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    if (key) out[key] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function setCookie(res, name, value, { maxAge } = {}) {
  const bits = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (maxAge !== undefined) bits.push(`Max-Age=${maxAge}`);
  if (process.env.COOKIE_SECURE === '1' || process.env.VERCEL) bits.push('Secure');
  res.setHeader('Set-Cookie', bits.join('; '));
}

export async function createSession(userId) {
  const token = randomToken();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  await run('INSERT INTO sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)',
    sha256(token), userId, expires.toISOString(), now.toISOString());
  return token;
}

export async function startSession(res, userId) {
  const token = await createSession(userId);
  setCookie(res, SESSION_COOKIE, token, { maxAge: SESSION_DAYS * 86_400 });
}

export async function endSession(req, res) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) await run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
  setCookie(res, SESSION_COOKIE, '', { maxAge: 0 });
}

export async function sessionUser(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  return (await get(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`,
  sha256(token), new Date().toISOString())) || null;
}

export function requireRole(user, role) {
  if (!user) throw new ApiError(401, 'Please sign in first.');
  if ((ROLE_RANK[user.role] ?? -1) < ROLE_RANK[role]) throw new ApiError(403, 'You do not have permission for this action.');
}

export function requireAnyRole(user, roles) {
  if (!user) throw new ApiError(401, 'Please sign in first.');
  if (!roles.includes(user.role)) throw new ApiError(403, 'You do not have permission for this action.');
}

export const selfUser = (u) => u && {
  id: u.id,
  username: u.username,
  email: u.email,
  role: u.role,
  status: u.status,
  membership: membershipTierInfo(u.membership_tier),
  displayName: u.display_name,
  avatar: u.avatar,
  bio: u.bio,
  favoriteClub: u.favorite_club,
  social: { facebook: u.facebook, tiktok: u.tiktok, telegram: u.telegram },
  phone: u.phone || '',
  phoneVerified: !!u.phone_verified_at,
  createdAt: u.created_at
};

export const publicUser = (u) => u && {
  id: u.id,
  username: u.username,
  displayName: u.display_name,
  avatar: u.avatar,
  bio: u.bio,
  favoriteClub: u.favorite_club,
  social: { facebook: u.facebook, tiktok: u.tiktok, telegram: u.telegram },
  role: u.role,
  membership: membershipTierInfo(u.membership_tier),
  createdAt: u.created_at
};

export async function getPitchBookingTotal(pitchId, date, startHour, hours) {
  const pitch = await get('SELECT * FROM pitches WHERE id = ? AND active = 1', pitchId);
  if (!pitch) throw new ApiError(404, 'Pitch not found.');
  const open = Math.max(pitch.open_hour, CLUB_HOURS.open);
  const close = Math.min(pitch.close_hour, CLUB_HOURS.close);
  if (startHour < open || startHour + hours > close) {
    throw new ApiError(400, `Bookings are open from ${formatHour(open)} to ${formatHour(close)}.`);
  }
  const total = bookingTotal(date, startHour, hours);
  if (total === null) throw new ApiError(400, 'Those hours are outside the court schedule.');
  return { pitch, total };
}
