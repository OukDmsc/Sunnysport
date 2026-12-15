import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dir = await mkdtemp(path.join(os.tmpdir(), 'sunny-test-'));
process.env.DB_PATH = path.join(dir, 'test.db');
process.env.DISABLE_RATE_LIMIT = '1';
process.env.NODE_ENV = 'test';
delete process.env.OPENAI_API_KEY;

const { startServer } = await import('../server/index.js');
const { db } = await import('../server/db.js');

let server;
let base;
const sessions = new Map();

async function api(pathname, { method = 'GET', body, session } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (session && sessions.has(session)) headers.cookie = sessions.get(session);
  const res = await fetch(base + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  if (session && setCookie.length) sessions.set(session, setCookie[0].split(';')[0]);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, data };
}

async function login(session, emailOrUsername, password) {
  const r = await api('/api/auth/login', { method: 'POST', body: { emailOrUsername, password }, session });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.user;
}

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.on('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  await rm(dir, { recursive: true, force: true });
});

test('health, config and seeded content are available', async () => {
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.club, 'Sunny Sport Club');
  const config = await api('/api/config');
  assert.equal(config.data.currency, 'USD');
  assert.equal(config.data.aiMode, 'local');
  assert.deepEqual(config.data.languages, ['en', 'km']);

  const products = await api('/api/products');
  assert.ok(products.data.products.length >= 10);
  const pitches = await api('/api/pitches');
  assert.ok(pitches.data.pitches.length >= 3);
  const players = await api('/api/players');
  assert.ok(players.data.players.length >= 8);
  const teams = await api('/api/teams');
  assert.ok(teams.data.teams.length >= 2);
});

test('register, session, profile update and logout', async () => {
  const username = `tester${Date.now()}`;
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: { username, email: `${username}@example.com`, password: 'Secret123!', displayName: 'Test Player' },
    session: 'new'
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  assert.equal(reg.data.user.displayName, 'Test Player');
  assert.equal(reg.data.user.role, 'user');
  assert.equal(reg.data.user.password_hash, undefined);

  const me = await api('/api/auth/me', { session: 'new' });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, username);

  const patch = await api('/api/me', {
    method: 'PATCH',
    body: { displayName: 'Renamed Player', bio: 'Hello', favoriteClub: 'Sunny FC', facebook: 'myfacebook', tiktok: '@mytiktok', telegram: '@mytelegram' },
    session: 'new'
  });
  assert.equal(patch.status, 200);
  assert.equal(patch.data.user.displayName, 'Renamed Player');
  assert.equal(patch.data.user.social.telegram, '@mytelegram');

  const out = await api('/api/auth/logout', { method: 'POST', session: 'new' });
  assert.equal(out.status, 200);
  const meAfter = await api('/api/auth/me', { session: 'new' });
  assert.equal(meAfter.status, 401);
});

test('login rejects a wrong password and accepts seeded users', async () => {
  const bad = await api('/api/auth/login', { method: 'POST', body: { emailOrUsername: 'fan', password: 'wrong-password' } });
  assert.equal(bad.status, 401);
  const fan = await login('fan', 'fan@sunny.club', 'SunnyFan123!');
  assert.equal(fan.role, 'user');
  await login('staff', 'staff', 'SunnyStaff123!');
  await login('owner', 'owner', 'SunnyOwner123!');
  await login('admin', 'admin', 'SunnyAdmin123!');
});

test('shop: staff can add products, a fan can buy and staff can fulfil', async () => {
  const denied = await api('/api/products', {
    method: 'POST', body: { name: 'Denied', priceCents: 100 }, session: 'fan'
  });
  assert.equal(denied.status, 403);

  const created = await api('/api/products', {
    method: 'POST',
    body: { name: 'Test Scarf', description: 'Warm scarf', priceCents: 1900, category: 'Accessories', image: '🧣', stock: 5 },
    session: 'staff'
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const productId = created.data.product.id;

  const add = await api('/api/cart', { method: 'POST', body: { productId, qty: 2 }, session: 'fan' });
  assert.equal(add.status, 200);
  assert.equal(add.data.count, 2);
  assert.equal(add.data.totalCents, 3800);

  const order = await api('/api/orders', {
    method: 'POST',
    body: { contactName: 'Somchai Fan', contactPhone: '020 123456', address: 'Vientiane' },
    session: 'fan'
  });
  assert.equal(order.status, 201, JSON.stringify(order.data));
  assert.equal(order.data.order.totalCents, 3800);
  assert.equal(order.data.order.items[0].qty, 2);

  const stock = await api(`/api/products/${productId}`);
  assert.equal(stock.data.product.stock, 3);

  const fulfil = await api(`/api/orders/${order.data.order.id}`, {
    method: 'PATCH', body: { status: 'paid' }, session: 'staff'
  });
  assert.equal(fulfil.status, 200);
  assert.equal(fulfil.data.order.status, 'paid');

  const mine = await api('/api/orders', { session: 'fan' });
  assert.ok(mine.data.orders.some((o) => o.id === order.data.order.id));
});

test('stadium: slots, booking, conflict detection and cancellation', async () => {
  const pitches = await api('/api/pitches');
  const pitch = pitches.data.pitches[0];
  const date = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const slots = await api(`/api/pitches/${pitch.id}/slots?date=${date}`);
  assert.equal(slots.status, 200);
  const free = slots.data.slots.find((s) => s.available);
  assert.ok(free);

  const booked = await api('/api/bookings', {
    method: 'POST',
    body: { pitchId: pitch.id, date, startHour: free.hour, hours: 1, note: 'Test match' },
    session: 'fan'
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.data));
  assert.equal(booked.data.booking.status, 'pending');

  const conflict = await api('/api/bookings', {
    method: 'POST',
    body: { pitchId: pitch.id, date, startHour: free.hour, hours: 1 },
    session: 'fan'
  });
  assert.equal(conflict.status, 409);

  const cancel = await api(`/api/bookings/${booked.data.booking.id}`, {
    method: 'PATCH', body: { status: 'cancelled' }, session: 'fan'
  });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.data.booking.status, 'cancelled');

  const after = await api(`/api/pitches/${pitch.id}/slots?date=${date}`);
  assert.equal(after.data.slots.find((s) => s.hour === free.hour).available, true);
});

test('community: reactions, comments and teams with coach and leader', async () => {
  const players = await api('/api/players', { session: 'fan' });
  const player = players.data.players.find((p) => !p.myReaction) || players.data.players[0];

  const react = await api(`/api/players/${player.id}/reactions`, {
    method: 'POST', body: { type: 'fire' }, session: 'fan'
  });
  assert.equal(react.status, 200);
  assert.equal(react.data.myReaction, 'fire');

  const comment = await api(`/api/players/${player.id}/comments`, {
    method: 'POST', body: { body: 'Great player!' }, session: 'fan'
  });
  assert.equal(comment.status, 201);
  const detail = await api(`/api/players/${player.id}`);
  assert.ok(detail.data.comments.some((c) => c.id === comment.data.comment.id));

  const created = await api('/api/teams', {
    method: 'POST',
    body: { name: `Test Team ${Date.now()}`, description: 'Test squad', city: 'Vientiane' },
    session: 'fan'
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.equal(created.data.myRole, 'leader');
  const teamId = created.data.team.id;

  const joined = await api(`/api/teams/${teamId}/join`, { method: 'POST', session: 'staff' });
  assert.equal(joined.status, 200);
  assert.equal(joined.data.members.length, 2);

  const staffId = joined.data.members.find((m) => m.role === 'member').userId;
  const promoted = await api(`/api/teams/${teamId}/members/${staffId}`, {
    method: 'PATCH', body: { role: 'coach' }, session: 'fan'
  });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.data.team.coachName, 'Kai Staff');

  const denied = await api(`/api/teams/${teamId}/members/${staffId}`, {
    method: 'PATCH', body: { role: 'leader' }, session: 'staff'
  });
  assert.equal(denied.status, 403);

  const transfer = await api(`/api/teams/${teamId}/members/${staffId}`, {
    method: 'PATCH', body: { role: 'leader' }, session: 'fan'
  });
  assert.equal(transfer.status, 200);
  assert.equal(transfer.data.myRole, 'member');
  assert.equal(transfer.data.team.leaderName, 'Kai Staff');
});

test('password recovery creates a token and resets the password', async () => {
  const username = `recover${Date.now()}`;
  await api('/api/auth/register', {
    method: 'POST',
    body: { username, email: `${username}@example.com`, password: 'OldPassword1!' },
    session: 'recover'
  });
  const forgot = await api('/api/auth/forgot-password', {
    method: 'POST', body: { email: `${username}@example.com` }
  });
  assert.equal(forgot.status, 200);
  assert.ok(forgot.data.resetToken);

  const reset = await api('/api/auth/reset-password', {
    method: 'POST', body: { token: forgot.data.resetToken, password: 'NewPassword1!' }
  });
  assert.equal(reset.status, 200);

  const oldLogin = await api('/api/auth/login', {
    method: 'POST', body: { emailOrUsername: username, password: 'OldPassword1!' }
  });
  assert.equal(oldLogin.status, 401);
  await login('recover', username, 'NewPassword1!');

  const reuse = await api('/api/auth/reset-password', {
    method: 'POST', body: { token: forgot.data.resetToken, password: 'Another123!' }
  });
  assert.equal(reuse.status, 400);
});

test('roles: staff cannot list users, admin can, owner can change roles', async () => {
  const denied = await api('/api/admin/users', { session: 'staff' });
  assert.equal(denied.status, 403);
  const stats = await api('/api/admin/stats', { session: 'staff' });
  assert.equal(stats.status, 200);
  assert.ok(stats.data.stats.users >= 5);

  const list = await api('/api/admin/users', { session: 'owner' });
  assert.equal(list.status, 200);
  const target = list.data.users.find((u) => u.username === 'fan');
  const promoted = await api(`/api/admin/users/${target.id}`, {
    method: 'PATCH', body: { role: 'staff' }, session: 'owner'
  });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.data.user.role, 'staff');
  await api(`/api/admin/users/${target.id}`, { method: 'PATCH', body: { role: 'user' }, session: 'owner' });

  const notOwner = await api(`/api/admin/users/${target.id}`, {
    method: 'PATCH', body: { role: 'admin' }, session: 'admin'
  });
  assert.equal(notOwner.status, 403);
});

test('AI helper answers locally without an API key, in English and Khmer', async () => {
  const r = await api('/api/ai/chat', { method: 'POST', body: { message: 'How do I book a pitch?' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.source, 'local');
  assert.match(r.data.reply, /Stadium/i);
  assert.ok(r.data.suggestions.length > 0);

  const kh = await api('/api/ai/chat', { method: 'POST', body: { message: 'How do I book a pitch?', lang: 'km' } });
  assert.equal(kh.status, 200);
  assert.match(kh.data.reply, /[\u1780-\u17ff]/);
});
