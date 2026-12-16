import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = '1';
delete process.env.OPENAI_API_KEY;
delete process.env.INFOBIP_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_ID;
if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is required. Add it to .env.local (see README).');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { startServer } = await import('../server/index.js');
const { pool, query } = await import('../server/db.js');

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
  // Run against a disposable schema in the dedicated test database.
  await query('DROP SCHEMA IF EXISTS public CASCADE');
  await query('CREATE SCHEMA public');
  server = startServer(0);
  await new Promise((resolve) => server.on('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test('health, config and seeded content are available', async () => {
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.club, 'Sunny Sport Club');
  const config = await api('/api/config');
  assert.equal(config.data.currency, 'USD');
  assert.equal(config.data.aiMode, 'local');
  assert.deepEqual(config.data.languages, ['en', 'km']);
  assert.deepEqual(config.data.membershipTiers.map((tier) => [tier.id, tier.memberType, tier.discountPercent]), [
    ['bronze', 'Basic Member', 5], ['silver', 'Standard Member', 10],
    ['gold', 'Premium Member', 15], ['diamond', 'VIP Member', 20]
  ]);

  const products = await api('/api/products');
  assert.ok(products.data.products.length >= 10);
  const pitches = await api('/api/pitches');
  assert.deepEqual(pitches.data.pitches.map((pitch) => [pitch.name, pitch.kind]), [['Sunny Stadium 9v9', '9v9']]);
  const players = await api('/api/players');
  assert.ok(Array.isArray(players.data.players));
  const teams = await api('/api/teams');
  assert.ok(teams.data.teams.length >= 2);
});

test('existing stadium pitches are retired in favor of Sunny Stadium 9v9', async () => {
  for (const name of ['Sunny Arena', 'Sunny Court 7', 'Sunny Futsal']) {
    await query(`INSERT INTO pitches (name,kind,surface,price_per_hour_cents,open_hour,close_hour,image,active)
      VALUES (?, 'Football', 'Grass', 1000, 8, 21, '', 1)`, name);
  }
  const { seed } = await import('../server/seed.js');
  await seed();
  const available = await api('/api/pitches');
  assert.deepEqual(available.data.pitches.map((pitch) => pitch.name), ['Sunny Stadium 9v9']);
  for (const name of ['Sunny Arena', 'Sunny Court 7', 'Sunny Futsal']) {
    const retired = await query('SELECT active FROM pitches WHERE name = ?', name);
    assert.equal(retired.rows[0].active, 0);
  }
});

test('court pricing follows the weekday/weekend schedule', async () => {
  const { priceForHour, bookingTotal, formatHour } = await import('../server/pricing.js');
  const { MEMBERSHIP_TIERS, membershipDiscount, membershipTier } = await import('../server/membership.js');
  assert.equal(formatHour(0), '12:00 AM');
  assert.equal(formatHour(8), '8:00 AM');
  assert.equal(formatHour(12), '12:00 PM');
  assert.equal(formatHour(17), '5:00 PM');
  assert.deepEqual(MEMBERSHIP_TIERS.map((tier) => tier.discountPercent), [5, 10, 15, 20]);
  assert.deepEqual(MEMBERSHIP_TIERS.map((tier) => membershipDiscount(10_000, tier.id)), [500, 1000, 1500, 2000]);
  assert.equal(membershipTier('none'), null);
  assert.equal(membershipDiscount(10_000, 'none'), 0);
  assert.equal(membershipDiscount(10_000, undefined), 0);
  assert.equal(priceForHour('2026-12-21', 9), 1000);  // Monday daytime
  assert.equal(priceForHour('2026-12-21', 18), 1500); // Monday evening
  assert.equal(priceForHour('2026-12-19', 9), 1500);  // Saturday daytime
  assert.equal(priceForHour('2026-12-19', 18), 2000); // Saturday evening
  assert.equal(priceForHour('2026-12-21', 7), null);
  assert.equal(priceForHour('2026-12-21', 21), null);
  assert.equal(bookingTotal('2026-12-21', 16, 2), 1000 + 1500);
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
  assert.equal(reg.data.user.membership, null);
  assert.equal(reg.data.user.password_hash, undefined);

  const me = await api('/api/auth/me', { session: 'new' });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.username, username);

  const patch = await api('/api/me', {
    method: 'PATCH',
    body: { displayName: 'Renamed Player', bio: 'Hello', avatar: 'data:image/jpeg;base64,/9j/2Q==', favoriteClub: 'Sunny FC', facebook: 'myfacebook', tiktok: '@mytiktok', telegram: '@mytelegram' },
    session: 'new'
  });
  assert.equal(patch.status, 200);
  assert.equal(patch.data.user.displayName, 'Renamed Player');
  assert.equal(patch.data.user.avatar, 'data:image/jpeg;base64,/9j/2Q==');
  assert.equal(patch.data.user.social.telegram, '@mytelegram');
  const unsafePhoto = await api('/api/me', {
    method: 'PATCH', body: { avatar: 'data:image/svg+xml;base64,PHN2Zz4=' }, session: 'new'
  });
  assert.equal(unsafePhoto.status, 400);
  const photoUrl = await api('/api/me', {
    method: 'PATCH', body: { avatar: 'https://example.com/profile.jpg' }, session: 'new'
  });
  assert.equal(photoUrl.status, 400);

  const meBeforeTier = await api('/api/auth/me', { session: 'new' });
  assert.equal(meBeforeTier.data.user.membership, null);
  await login('admin', 'admin', 'SunnyAdmin123!');
  const userList = await api('/api/admin/users', { session: 'admin' });
  assert.equal(userList.status, 200, JSON.stringify(userList.data));
  const newUser = userList.data.users.find((user) => user.username === username);
  const diamondUpdate = await api(`/api/admin/users/${newUser.id}`, {
    method: 'PATCH', body: { membershipTier: 'diamond' }, session: 'admin'
  });
  assert.equal(diamondUpdate.status, 200);
  assert.equal(diamondUpdate.data.user.membership.id, 'diamond');
  const meAfterTier = await api('/api/auth/me', { session: 'new' });
  assert.equal(meAfterTier.data.user.membership.id, 'diamond');
  assert.equal((await api('/api/admin/users', { session: 'new' })).status, 403);

  const out = await api('/api/auth/logout', { method: 'POST', session: 'new' });
  assert.equal(out.status, 200);
  const meAfter = await api('/api/auth/me', { session: 'new' });
  assert.equal(meAfter.status, 401);
});

test('registration accepts email or phone and password login accepts both identifiers', async () => {
  const suffix = Date.now();
  const emailUser = await api('/api/auth/register', {
    method: 'POST',
    body: { username: `emailuser${suffix}`, email: `emailuser${suffix}@example.com`, password: 'EmailUser123!' }
  });
  assert.equal(emailUser.status, 201, JSON.stringify(emailUser.data));
  await login('email-login', `emailuser${suffix}@example.com`, 'EmailUser123!');

  const phoneUser = await api('/api/auth/register', {
    method: 'POST',
    body: { username: `phoneuser${suffix}`, phone: `+85620${suffix.toString().slice(-8).padStart(8, '0')}`, password: 'PhoneUser123!' }
  });
  assert.equal(phoneUser.status, 201, JSON.stringify(phoneUser.data));
  const phone = phoneUser.data.user.phone;
  await login('phone-login', phone, 'PhoneUser123!');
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
  const fan = (await api('/api/admin/users', { session: 'admin' })).data.users.find((user) => user.username === 'fan');
  await api(`/api/admin/users/${fan.id}`, { method: 'PATCH', body: { membershipTier: 'bronze' }, session: 'admin' });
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

  const uploadedPhoto = await api('/api/products', {
    method: 'POST',
    body: { name: 'Uploaded photo item', priceCents: 1500, image: 'data:image/webp;base64,UklGRg==' },
    session: 'staff'
  });
  assert.equal(uploadedPhoto.status, 201, JSON.stringify(uploadedPhoto.data));
  assert.equal(uploadedPhoto.data.product.image, 'data:image/webp;base64,UklGRg==');
  const unsafeImage = await api('/api/products', {
    method: 'POST',
    body: { name: 'Unsafe image item', priceCents: 1500, image: 'data:image/svg+xml;base64,PHN2Zz4=' },
    session: 'staff'
  });
  assert.equal(unsafeImage.status, 400);

  const add = await api('/api/cart', { method: 'POST', body: { productId, qty: 2 }, session: 'fan' });
  assert.equal(add.status, 200);
  assert.equal(add.data.count, 2);
  assert.equal(add.data.subtotalCents, 3800);
  assert.equal(add.data.discountCents, 190);
  assert.equal(add.data.totalCents, 3610);

  const order = await api('/api/orders', {
    method: 'POST',
    body: { contactName: 'Somchai Fan', contactPhone: '020 123456', address: 'Vientiane' },
    session: 'fan'
  });
  assert.equal(order.status, 201, JSON.stringify(order.data));
  assert.equal(order.data.order.subtotalCents, 3800);
  assert.equal(order.data.order.discountCents, 190);
  assert.equal(order.data.order.discountPercent, 5);
  assert.equal(order.data.order.totalCents, 3610);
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
  await api(`/api/admin/users/${fan.id}`, { method: 'PATCH', body: { membershipTier: 'none' }, session: 'admin' });
});

test('stadium: slots, booking, conflict detection and cancellation', async () => {
  const pitches = await api('/api/pitches');
  const pitch = pitches.data.pitches[0];
  const date = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const slots = await api(`/api/pitches/${pitch.id}/slots?date=${date}`, { session: 'fan' });
  assert.equal(slots.status, 200);
  assert.equal(slots.data.slots[0].label, '8:00 AM - 9:00 AM');
  const { priceForHour } = await import('../server/pricing.js');
  for (const slot of slots.data.slots) assert.equal(slot.priceCents, priceForHour(date, slot.hour));
  const free = slots.data.slots.find((s) => s.available);
  assert.ok(free);

  const booked = await api('/api/bookings', {
    method: 'POST',
    body: { pitchId: pitch.id, date, startHour: free.hour, hours: 1, note: 'Test match' },
    session: 'fan'
  });
  assert.equal(booked.status, 201, JSON.stringify(booked.data));
  assert.equal(booked.data.booking.status, 'pending');
  assert.equal(booked.data.booking.subtotalCents, free.priceCents);
  assert.equal(booked.data.booking.discountPercent, 0);
  assert.equal(booked.data.booking.discountCents, 0);
  assert.equal(booked.data.booking.totalCents, free.priceCents);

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

test('community: player profiles, team requests and team roles', async () => {
  const createdPlayer = await api('/api/players', {
    method: 'POST',
    body: { name: `Test Player ${Date.now()}`, club: 'Test FC', position: 'Forward', number: 7 },
    session: 'staff'
  });
  assert.equal(createdPlayer.status, 201, JSON.stringify(createdPlayer.data));
  const player = createdPlayer.data.player;

  const detail = await api(`/api/players/${player.id}`);
  assert.equal(detail.data.player.id, player.id);
  assert.equal(detail.data.comments, undefined);
  assert.equal(detail.data.player.reactions, undefined);
  assert.equal((await api(`/api/players/${player.id}/reactions`, {
    method: 'POST', body: { type: 'fire' }, session: 'fan'
  })).status, 404);
  assert.equal((await api(`/api/players/${player.id}/comments`, {
    method: 'POST', body: { body: 'Great player!' }, session: 'fan'
  })).status, 404);

  const teamName = `Test Team ${Date.now()}`;
  const denied = await api('/api/teams', {
    method: 'POST', body: { name: teamName, description: 'Test squad', city: 'Vientiane' }, session: 'fan'
  });
  assert.equal(denied.status, 403);

  for (const role of ['staff', 'admin', 'owner']) {
    const privilegedTeam = await api('/api/teams', {
      method: 'POST',
      body: { name: `${role} Team ${Date.now()}`, description: 'Staff-created squad' },
      session: role
    });
    assert.equal(privilegedTeam.status, 201, JSON.stringify(privilegedTeam.data));
  }

  const request = await api('/api/team-requests', {
    method: 'POST',
    body: { name: teamName, description: 'Test squad', city: 'Vientiane' },
    session: 'fan'
  });
  assert.equal(request.status, 201, JSON.stringify(request.data));

  const requests = await api('/api/team-requests?all=1', { session: 'staff' });
  assert.ok(requests.data.requests.some((r) => r.id === request.data.request.id));

  const approved = await api(`/api/team-requests/${request.data.request.id}`, {
    method: 'PATCH', body: { status: 'approved' }, session: 'staff'
  });
  assert.equal(approved.status, 200, JSON.stringify(approved.data));
  const teamId = approved.data.teamId;
  assert.ok(teamId);
  const approvedTeam = await api(`/api/teams/${teamId}`, { session: 'fan' });
  assert.equal(approvedTeam.data.myRole, 'leader');
  assert.equal(approvedTeam.data.roster.length, 0);

  const outsider = `rosteroutsider${Date.now()}`;
  await api('/api/auth/register', {
    method: 'POST',
    body: { username: outsider, email: `${outsider}@example.com`, password: 'Secret123!' },
    session: 'roster-outsider'
  });
  const rosterDenied = await api(`/api/teams/${teamId}/roster`, { session: 'roster-outsider' });
  assert.equal(rosterDenied.status, 403);
  const invalidRoster = await api(`/api/teams/${teamId}/roster`, {
    method: 'POST', body: { role: 'Player' }, session: 'fan'
  });
  assert.equal(invalidRoster.status, 400);
  const rosterCreated = await api(`/api/teams/${teamId}/roster`, {
    method: 'POST',
    body: { name: 'Sokha Chan', role: 'Forward', number: 10, contact: '+855 12 345 678', photo: 'assets/photos/sokha.jpg' },
    session: 'fan'
  });
  assert.equal(rosterCreated.status, 201, JSON.stringify(rosterCreated.data));
  assert.equal(rosterCreated.data.member.number, 10);
  assert.equal(rosterCreated.data.member.contact, '+855 12 345 678');
  const publicTeam = await api(`/api/teams/${teamId}`);
  assert.equal(publicTeam.data.roster[0].name, 'Sokha Chan');
  assert.equal(publicTeam.data.roster[0].contact, undefined);
  const rosterUpdated = await api(`/api/teams/${teamId}/roster/${rosterCreated.data.member.id}`, {
    method: 'PATCH', body: { role: 'Captain', number: 7 }, session: 'fan'
  });
  assert.equal(rosterUpdated.status, 200);
  assert.equal(rosterUpdated.data.member.role, 'Captain');
  assert.equal(rosterUpdated.data.member.contact, '+855 12 345 678');
  const rosterDeleted = await api(`/api/teams/${teamId}/roster/${rosterCreated.data.member.id}`, {
    method: 'DELETE', session: 'fan'
  });
  assert.equal(rosterDeleted.status, 200);

  const joined = await api(`/api/teams/${teamId}/join`, { method: 'POST', session: 'staff' });
  assert.equal(joined.status, 200);
  assert.equal(joined.data.members.length, 2);

  const staffId = joined.data.members.find((m) => m.role === 'member').userId;
  const promoted = await api(`/api/teams/${teamId}/members/${staffId}`, {
    method: 'PATCH', body: { role: 'coach' }, session: 'fan'
  });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.data.team.coachName, 'Kai Staff');

  const roleDenied = await api(`/api/teams/${teamId}/members/${staffId}`, {
    method: 'PATCH', body: { role: 'leader' }, session: 'staff'
  });
  assert.equal(roleDenied.status, 403);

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

test('OTP: verify a phone, sign in with it and recover the password', async () => {
  const username = `otp${Date.now()}`;
  const phone = `+85620${String(Date.now()).slice(-7)}`;
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: { username, email: `${username}@example.com`, password: 'OtpPassword1!' },
    session: 'otp'
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));

  const request = await api('/api/auth/phone/request', { method: 'POST', body: { phone }, session: 'otp' });
  assert.equal(request.status, 200, JSON.stringify(request.data));
  assert.match(request.data.devCode, /^\d{6}$/);

  const verify = await api('/api/auth/phone/verify', {
    method: 'POST', body: { phone, code: request.data.devCode }, session: 'otp'
  });
  assert.equal(verify.status, 200, JSON.stringify(verify.data));
  assert.equal(verify.data.user.phoneVerified, true);

  const loginRequest = await api('/api/auth/otp/request', { method: 'POST', body: { phone, purpose: 'login' } });
  assert.equal(loginRequest.status, 200);
  const loginVerify = await api('/api/auth/otp/verify', {
    method: 'POST', body: { phone, code: loginRequest.data.devCode, purpose: 'login' }, session: 'otp-login'
  });
  assert.equal(loginVerify.status, 200, JSON.stringify(loginVerify.data));
  assert.equal(loginVerify.data.user.username, username);

  const recoverRequest = await api('/api/auth/otp/request', { method: 'POST', body: { phone, purpose: 'recovery' } });
  const recoverVerify = await api('/api/auth/otp/verify', {
    method: 'POST',
    body: { phone, code: recoverRequest.data.devCode, purpose: 'recovery', newPassword: 'NewOtpPassword1!' }
  });
  assert.equal(recoverVerify.status, 200, JSON.stringify(recoverVerify.data));

  const login = await api('/api/auth/login', { method: 'POST', body: { emailOrUsername: username, password: 'NewOtpPassword1!' } });
  assert.equal(login.status, 200);

  const wrong = await api('/api/auth/otp/verify', { method: 'POST', body: { phone, code: '000000', purpose: 'login' } });
  assert.equal(wrong.status, 400);
});

test('OTP test code is only exposed in production when OTP_TEST_MODE is enabled', async () => {
  const { requestOtp } = await import('../server/otp.js');
  const phone = '+8562099999999';
  const prevEnv = process.env.NODE_ENV;
  const prevMode = process.env.OTP_TEST_MODE;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.OTP_TEST_MODE;
    const hidden = await requestOtp({ phone, purpose: 'login' });
    assert.equal(hidden.devCode, undefined);
    process.env.OTP_TEST_MODE = '1';
    const shown = await requestOtp({ phone, purpose: 'login' });
    assert.match(shown.devCode, /^\d{6}$/);
    assert.equal(shown.testMode, true);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevMode === undefined) delete process.env.OTP_TEST_MODE;
    else process.env.OTP_TEST_MODE = prevMode;
  }
});

test('roles: staff cannot list users, admin can, owner can change roles', async () => {
  const denied = await api('/api/admin/users', { session: 'staff' });
  assert.equal(denied.status, 403);
  const stats = await api('/api/admin/stats', { session: 'staff' });
  assert.equal(stats.status, 200);
  assert.ok(stats.data.stats.users >= 5);
  assert.equal((await api('/api/admin/activity', { session: 'fan' })).status, 403);
  assert.equal((await api('/api/admin/telegram', { session: 'fan' })).status, 403);
  assert.equal((await api('/api/admin/telegram/test', { method: 'POST', body: {}, session: 'fan' })).status, 403);
  for (const session of ['staff', 'admin', 'owner']) {
    assert.equal((await api('/api/admin/activity', { session })).status, 200);
    assert.deepEqual((await api('/api/admin/telegram', { session })).data, { configured: false });
  }
  assert.equal((await api('/api/admin/telegram/test', { method: 'POST', body: {}, session: 'staff' })).status, 503);

  const list = await api('/api/admin/users', { session: 'owner' });
  assert.equal(list.status, 200);
  const target = list.data.users.find((u) => u.username === 'fan');
  await login('fan-role-refresh', 'fan', 'SunnyFan123!');
  assert.equal(target.membership, null);
  const staffTierDenied = await api(`/api/admin/users/${target.id}`, {
    method: 'PATCH', body: { membershipTier: 'diamond' }, session: 'staff'
  });
  assert.equal(staffTierDenied.status, 403);
  const adminUser = list.data.users.find((user) => user.username === 'admin');
  const ownerTarget = list.data.users.find((user) => user.username === 'owner');
  const adminOwnerTierDenied = await api(`/api/admin/users/${ownerTarget.id}`, {
    method: 'PATCH', body: { membershipTier: 'diamond' }, session: 'admin'
  });
  assert.equal(adminOwnerTierDenied.status, 200);
  assert.equal(adminOwnerTierDenied.data.user.membership.id, 'diamond');
  const adminSelfTierDenied = await api(`/api/admin/users/${adminUser.id}`, {
    method: 'PATCH', body: { membershipTier: 'silver' }, session: 'admin'
  });
  assert.equal(adminSelfTierDenied.status, 400);
  const ownerSelfTierDenied = await api(`/api/admin/users/${list.data.users.find((user) => user.username === 'owner').id}`, {
    method: 'PATCH', body: { membershipTier: 'diamond' }, session: 'owner'
  });
  assert.equal(ownerSelfTierDenied.status, 400);
  const tierUpdated = await api(`/api/admin/users/${target.id}`, {
    method: 'PATCH', body: { membershipTier: 'gold' }, session: 'admin'
  });
  assert.equal(tierUpdated.status, 200);
  assert.equal(tierUpdated.data.user.membership.id, 'gold');
  await api(`/api/admin/users/${target.id}`, {
    method: 'PATCH', body: { membershipTier: 'none' }, session: 'owner'
  });
  const promoted = await api(`/api/admin/users/${target.id}`, {
    method: 'PATCH', body: { role: 'staff' }, session: 'owner'
  });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.data.user.role, 'staff');
  const refreshedRole = await api('/api/auth/me', { session: 'fan-role-refresh' });
  assert.equal(refreshedRole.data.user.role, 'staff');
  const demoted = await api(`/api/admin/users/${target.id}`, { method: 'PATCH', body: { role: 'user' }, session: 'owner' });
  assert.equal(demoted.status, 200);
  const refreshedDowngrade = await api('/api/auth/me', { session: 'fan-role-refresh' });
  assert.equal(refreshedDowngrade.data.user.role, 'user');

  const adminRoleEscalation = await api(`/api/admin/users/${target.id}`, {
    method: 'PATCH', body: { role: 'admin' }, session: 'admin'
  });
  assert.equal(adminRoleEscalation.status, 200);
  assert.equal(adminRoleEscalation.data.user.role, 'admin');
  const adminCanChangeToOwner = await api(`/api/admin/users/${target.id}`, {
    method: 'PATCH', body: { role: 'owner' }, session: 'admin'
  });
  assert.equal(adminCanChangeToOwner.status, 200);
  const adminReturnsTargetToUser = await api(`/api/admin/users/${target.id}`, {
    method: 'PATCH', body: { role: 'user' }, session: 'admin'
  });
  assert.equal(adminReturnsTargetToUser.status, 200);

  const { hashPassword } = await import('../server/security.js');
  await query(`INSERT INTO users
    (username,email,password_hash,role,display_name,status,created_at)
    VALUES ('testdev',NULL,?,?,?,?,?)`, hashPassword('TestDev123!'), 'dev', 'Test Dev', 'active', new Date().toISOString());
  await login('testdev', 'testdev', 'TestDev123!');

  const devStaff = await api('/api/admin/users', {
    method: 'POST', body: { username: 'devstaff', password: 'TestStaff123!', role: 'staff' }, session: 'testdev'
  });
  assert.equal(devStaff.status, 403);
  const devDirectory = await api('/api/admin/users', { session: 'testdev' });
  assert.equal(devDirectory.status, 200);
  const listedFan = devDirectory.data.users.find((user) => user.username === 'fan');
  assert.ok(listedFan);
  assert.equal(listedFan.email, undefined);
  assert.equal(listedFan.password_hash, undefined);
  const devRoleChange = await api(`/api/admin/users/${listedFan.id}`, {
    method: 'PATCH', body: { role: 'staff' }, session: 'testdev'
  });
  assert.equal(devRoleChange.status, 200, JSON.stringify(devRoleChange.data));
  assert.equal(devRoleChange.data.user.role, 'staff');
  assert.equal(devRoleChange.data.user.email, undefined);
  const devCanEditStaff = await api(`/api/admin/users/${listedFan.id}`, {
    method: 'PATCH', body: { role: 'user' }, session: 'testdev'
  });
  assert.equal(devCanEditStaff.status, 200);
  assert.equal(devCanEditStaff.data.user.role, 'user');
  const secondUser = await api('/api/auth/register', {
    method: 'POST', body: { username: `devtarget${Date.now()}`, email: `devtarget${Date.now()}@example.com`, password: 'TargetUser123!' }
  });
  const devCanPromoteAdmin = await api(`/api/admin/users/${secondUser.data.user.id}`, {
    method: 'PATCH', body: { role: 'admin' }, session: 'testdev'
  });
  assert.equal(devCanPromoteAdmin.status, 200);
  assert.equal(devCanPromoteAdmin.data.user.role, 'admin');
  assert.equal(devCanPromoteAdmin.data.user.email, undefined);
  const devCanAssignDiamond = await api(`/api/admin/users/${secondUser.data.user.id}`, {
    method: 'PATCH', body: { membershipTier: 'diamond' }, session: 'testdev'
  });
  assert.equal(devCanAssignDiamond.status, 200);
  assert.equal(devCanAssignDiamond.data.user.membership.id, 'diamond');

  const ownerStaff = await api('/api/admin/users', {
    method: 'POST', body: { username: 'ownerdev', password: 'TestDev123!', role: 'dev' }, session: 'owner'
  });
  assert.equal(ownerStaff.status, 200, JSON.stringify(ownerStaff.data));
  assert.equal(ownerStaff.data.user.role, 'dev');

  const adminStaff = await api('/api/admin/users', {
    method: 'POST', body: { username: 'adminstaff2', password: 'TestStaff123!', role: 'staff' }, session: 'admin'
  });
  assert.equal(adminStaff.status, 200, JSON.stringify(adminStaff.data));
  assert.equal(adminStaff.data.user.role, 'staff');
  const adminPrivilegedCreate = await api('/api/admin/users', {
    method: 'POST', body: { username: 'adminowner', password: 'TestOwner123!', role: 'owner' }, session: 'admin'
  });
  assert.equal(adminPrivilegedCreate.status, 403);

  const staffCreate = await api('/api/admin/users', {
    method: 'POST', body: { username: 'deniedstaff', password: 'TestStaff123!', role: 'staff' }, session: 'staff'
  });
  assert.equal(staffCreate.status, 403);
});

test('role design defines nine visual identities without membership privilege escalation', async () => {
  const { ROLE_IDENTITIES, identityFor, workspaceTabsFor } = await import('../public/js/role-design.js');
  assert.equal(Object.keys(ROLE_IDENTITIES).length, 9);
  assert.equal(new Set(Object.values(ROLE_IDENTITIES).map((identity) => identity.accent)).size, 9);
  for (const identity of Object.values(ROLE_IDENTITIES)) {
    assert.ok(identity.label);
    assert.ok(identity.icon);
    assert.match(identity.accent, /^#[0-9A-F]{6}$/i);
  }
  assert.equal(identityFor({ role: 'user', membership: { id: 'diamond' } }).key, 'diamond');
  assert.equal(identityFor({ role: 'admin', membership: { id: 'diamond' } }).key, 'admin');
  assert.equal(identityFor({ role: 'user', membership: null }).key, 'user');
  assert.ok(workspaceTabsFor({ role: 'dev' }).includes('system'));
  assert.ok(workspaceTabsFor({ role: 'dev' }).includes('users'));
  assert.ok(workspaceTabsFor({ role: 'owner' }).includes('users'));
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

test('new orders, bookings and status changes send Telegram alerts', async () => {
  const originalFetch = globalThis.fetch;
  const previousToken = process.env.TELEGRAM_BOT_TOKEN;
  const previousChatId = process.env.TELEGRAM_CHAT_ID;
  const messages = [];
  process.env.TELEGRAM_BOT_TOKEN = 'test-bot-token';
  process.env.TELEGRAM_CHAT_ID = '-1001234567890';
  globalThis.fetch = async (input, options) => {
    if (String(input).startsWith(base)) return originalFetch(input, options);
    assert.equal(String(input), 'https://api.telegram.org/bottest-bot-token/sendMessage');
    messages.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { 'content-type': 'application/json' }
    });
  };

  try {
    const product = await api('/api/products', {
      method: 'POST',
      body: { name: `Alert item ${Date.now()}`, priceCents: 2350, stock: 2 },
      session: 'staff'
    });
    assert.equal(product.status, 201);
    await api('/api/cart', { method: 'POST', body: { productId: product.data.product.id, qty: 1 }, session: 'fan' });
    const order = await api('/api/orders', {
      method: 'POST',
      body: { contactName: 'Test Member', address: 'Test address' },
      session: 'fan'
    });
    assert.equal(order.status, 201);
    await api(`/api/orders/${order.data.order.id}`, {
      method: 'PATCH', body: { status: 'paid' }, session: 'staff'
    });

    const pitches = await api('/api/pitches');
    const pitch = pitches.data.pitches[0];
    const date = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
    const slots = await api(`/api/pitches/${pitch.id}/slots?date=${date}`);
    const free = slots.data.slots.find((slot) => slot.available);
    const booking = await api('/api/bookings', {
      method: 'POST',
      body: { pitchId: pitch.id, date, startHour: free.hour, hours: 1 },
      session: 'fan'
    });
    assert.equal(booking.status, 201);
    await api(`/api/bookings/${booking.data.booking.id}`, {
      method: 'PATCH', body: { status: 'confirmed' }, session: 'staff'
    });

    assert.equal(messages.length, 4);
    assert.match(messages[0].text, /New order #/);
    assert.match(messages[1].text, /Order #.*changed to paid/);
    assert.match(messages[2].text, /New booking #/);
    assert.match(messages[2].text, /8:00 AM|9:00 AM|10:00 AM|11:00 AM|12:00 PM|[1-8]:00 PM/);
    assert.match(messages[3].text, /Booking #.*changed to confirmed/);
    assert.equal(messages.some((message) => message.text.includes('Test address')), false);

    const activity = await api('/api/admin/activity', { session: 'staff' });
    assert.ok(activity.data.activity.some((item) => item.kind === 'Order'));
    assert.ok(activity.data.activity.some((item) => item.kind === 'Booking'));
  } finally {
    globalThis.fetch = originalFetch;
    if (previousToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = previousToken;
    if (previousChatId === undefined) delete process.env.TELEGRAM_CHAT_ID;
    else process.env.TELEGRAM_CHAT_ID = previousChatId;
  }
});
