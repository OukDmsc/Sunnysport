import { all, get, run } from '../db.js';
import {
  ApiError, getPitchBookingTotal, idParam, integer, oneOf, optionalText, requireRole, route, text
} from '../lib.js';
import { CLUB_HOURS, formatHour, minPriceCents, priceForHour, pricingSummary } from '../pricing.js';
import { membershipDiscount, membershipTier } from '../membership.js';
import { sendTelegramAlert } from '../telegram.js';

const pitchOut = (p) => ({
  id: p.id, name: p.name, kind: p.kind, surface: p.surface, pricePerHourCents: p.price_per_hour_cents,
  openHour: p.open_hour, closeHour: p.close_hour, image: p.image, active: !!p.active,
  fromPriceCents: minPriceCents
});

const bookingOut = (b) => ({
  id: b.id, pitchId: b.pitch_id, pitchName: b.pitch_name || null, userId: b.user_id,
  userName: b.user_name || null, date: b.date, startHour: b.start_hour, hours: b.hours,
  subtotalCents: b.subtotal_cents || b.total_cents,
  discountCents: b.discount_cents || 0,
  discountPercent: b.discount_percent || 0,
  totalCents: b.total_cents, status: b.status, note: b.note, createdAt: b.created_at
});

function bookingDate(value) {
  const s = text(value, 'Date', { max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new ApiError(400, 'Date must look like 2026-12-31.');
  const d = new Date(`${s}T00:00:00`);
  if (Number.isNaN(d.getTime())) throw new ApiError(400, 'Invalid date.');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (d < today) throw new ApiError(400, 'Choose today or a future date.');
  if (d > new Date(today.getTime() + 60 * 86_400_000)) throw new ApiError(400, 'Bookings open up to 60 days ahead.');
  return s;
}

function pitchValues(body, existing = null) {
  const base = existing ?? { name: '', kind: 'Football', surface: 'Grass', price_per_hour_cents: 0, open_hour: 6, close_hour: 23, image: '', active: 1 };
  const openHour = body.openHour !== undefined ? integer(body.openHour, 'Opening hour', { min: 0, max: 23 }) : base.open_hour;
  const closeHour = body.closeHour !== undefined ? integer(body.closeHour, 'Closing hour', { min: 1, max: 24 }) : base.close_hour;
  if (openHour >= closeHour) throw new ApiError(400, 'Closing hour must be after opening hour.');
  if (openHour < CLUB_HOURS.open || closeHour > CLUB_HOURS.close) {
    throw new ApiError(400, `Pitches must be inside club hours (${String(CLUB_HOURS.open).padStart(2, '0')}:00-${String(CLUB_HOURS.close).padStart(2, '0')}:00).`);
  }
  return {
    name: body.name !== undefined ? text(body.name, 'Pitch name', { max: 80 }) : base.name,
    kind: body.kind !== undefined ? text(body.kind, 'Pitch type', { max: 40 }) : base.kind,
    surface: body.surface !== undefined ? text(body.surface, 'Surface', { max: 40 }) : base.surface,
    pricePerHourCents: body.pricePerHourCents !== undefined ? integer(body.pricePerHourCents, 'Price per hour', { max: 100_000_000 }) : base.price_per_hour_cents,
    openHour, closeHour,
    image: body.image !== undefined ? optionalText(body.image, 'Image', { max: 500 }) : base.image,
    active: body.active !== undefined ? (body.active ? 1 : 0) : base.active
  };
}

async function listPitches(ctx) {
  const staff = ctx.user && ['staff', 'admin', 'owner', 'dev'].includes(ctx.user.role);
  const allPitches = staff && ctx.query.get('all') === '1';
  const rows = await all(`SELECT * FROM pitches ${allPitches ? '' : 'WHERE active = 1'} ORDER BY name`);
  return { pitches: rows.map(pitchOut), pricing: pricingSummary() };
}

async function createPitch(ctx) {
  requireRole(ctx.user, 'staff');
  const v = pitchValues(ctx.body);
  const pitch = await get(`INSERT INTO pitches (name,kind,surface,price_per_hour_cents,open_hour,close_hour,image,active)
    VALUES (?,?,?,?,?,?,?,?) RETURNING *`, v.name, v.kind, v.surface, v.pricePerHourCents, v.openHour, v.closeHour, v.image, v.active);
  ctx.status = 201;
  return { pitch: pitchOut(pitch) };
}

async function updatePitch(ctx) {
  requireRole(ctx.user, 'staff');
  const p = await get('SELECT * FROM pitches WHERE id = ?', idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Pitch not found.');
  const v = pitchValues(ctx.body, p);
  const pitch = await get(`UPDATE pitches SET name=?, kind=?, surface=?, price_per_hour_cents=?, open_hour=?, close_hour=?, image=?, active=? WHERE id=? RETURNING *`,
    v.name, v.kind, v.surface, v.pricePerHourCents, v.openHour, v.closeHour, v.image, v.active, p.id);
  return { pitch: pitchOut(pitch) };
}

async function deletePitch(ctx) {
  requireRole(ctx.user, 'staff');
  const p = await get('SELECT * FROM pitches WHERE id = ?', idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Pitch not found.');
  await run('UPDATE pitches SET active = 0 WHERE id = ?', p.id);
  return { ok: true };
}

async function pitchSlots(ctx) {
  const pitch = await get('SELECT * FROM pitches WHERE id = ? AND active = 1', idParam(ctx.params.id));
  if (!pitch) throw new ApiError(404, 'Pitch not found.');
  const date = bookingDate(ctx.query.get('date') || new Date().toISOString().slice(0, 10));
  const booked = await all("SELECT start_hour, hours FROM bookings WHERE pitch_id = ? AND date = ? AND status != 'cancelled'", pitch.id, date);
  const open = Math.max(pitch.open_hour, CLUB_HOURS.open);
  const close = Math.min(pitch.close_hour, CLUB_HOURS.close);
  const slots = [];
  const tier = ctx.user ? membershipTier(ctx.user.membership_tier) : null;
  for (let hour = open; hour < close; hour++) {
    const available = !booked.some((b) => b.start_hour < hour + 1 && b.start_hour + b.hours > hour);
    const subtotalCents = priceForHour(date, hour);
    const discountCents = tier ? membershipDiscount(subtotalCents, tier.id) : 0;
    slots.push({
      hour,
      label: `${formatHour(hour)} - ${formatHour(hour + 1)}`,
      available,
      priceCents: subtotalCents - discountCents,
      subtotalCents,
      discountPercent: tier?.discountPercent || 0
    });
  }
  return { date, pitch: pitchOut(pitch), slots };
}

async function createBooking(ctx) {
  const pitchId = integer(ctx.body.pitchId, 'Pitch', { min: 1 });
  const date = bookingDate(ctx.body.date);
  const startHour = integer(ctx.body.startHour, 'Start hour', { min: 0, max: 23 });
  const hours = integer(ctx.body.hours ?? 1, 'Hours', { min: 1, max: 4 });
  const note = optionalText(ctx.body.note, 'Note', { max: 300 });
  const { pitch, total: subtotal } = await getPitchBookingTotal(pitchId, date, startHour, hours);
  const tier = membershipTier(ctx.user.membership_tier);
  const discount = membershipDiscount(subtotal, ctx.user.membership_tier);
  const discountPercent = tier?.discountPercent || 0;
  const total = subtotal - discount;

  const conflict = await get(`SELECT 1 FROM bookings WHERE pitch_id = ? AND date = ? AND status != 'cancelled'
    AND start_hour < ? AND start_hour + hours > ?`, pitch.id, date, startHour + hours, startHour);
  if (conflict) throw new ApiError(409, 'That time is already booked. Please pick another slot.');

  const booking = await get(`INSERT INTO bookings (pitch_id,user_id,date,start_hour,hours,total_cents,subtotal_cents,discount_cents,discount_percent,status,note,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`, pitch.id, ctx.user.id, date, startHour, hours, total, subtotal, discount, discountPercent, 'pending', note, new Date().toISOString());
  ctx.status = 201;
  const row = await get(`SELECT b.*, p.name AS pitch_name, u.display_name AS user_name FROM bookings b
    JOIN pitches p ON p.id = b.pitch_id JOIN users u ON u.id = b.user_id WHERE b.id = ?`, booking.id);
  await sendTelegramAlert(`New booking #${row.id}\nMember: ${row.user_name}\nPitch: ${row.pitch_name}\nDate: ${row.date}\nTime: ${formatHour(row.start_hour)} - ${formatHour(row.start_hour + row.hours)}\nMember discount: ${row.discount_percent}%\nTotal: ${(row.total_cents / 100).toFixed(2)} ${process.env.CURRENCY || 'USD'}\nStatus: ${row.status}`);
  return { booking: bookingOut(row) };
}

async function listBookings(ctx) {
  const staff = ['staff', 'admin', 'owner', 'dev'].includes(ctx.user.role);
  const allBookings = staff && ctx.query.get('all') === '1';
  const rows = allBookings
    ? await all(`SELECT b.*, p.name AS pitch_name, u.display_name AS user_name FROM bookings b
        JOIN pitches p ON p.id = b.pitch_id JOIN users u ON u.id = b.user_id ORDER BY b.date DESC, b.start_hour DESC LIMIT 300`)
    : await all(`SELECT b.*, p.name AS pitch_name, u.display_name AS user_name FROM bookings b
        JOIN pitches p ON p.id = b.pitch_id JOIN users u ON u.id = b.user_id WHERE b.user_id = ? ORDER BY b.date DESC, b.start_hour DESC`, ctx.user.id);
  return { bookings: rows.map(bookingOut) };
}

async function updateBooking(ctx) {
  const b = await get('SELECT * FROM bookings WHERE id = ?', idParam(ctx.params.id));
  if (!b) throw new ApiError(404, 'Booking not found.');
  const staff = ['staff', 'admin', 'owner', 'dev'].includes(ctx.user.role);
  const status = oneOf(ctx.body.status, 'Status', ['pending', 'confirmed', 'cancelled', 'completed']);

  if (staff) {
    if (b.status === 'cancelled' && status !== 'cancelled') throw new ApiError(400, 'Cancelled bookings cannot be reopened.');
    await run('UPDATE bookings SET status = ? WHERE id = ?', status, b.id);
  } else {
    if (b.user_id !== ctx.user.id) throw new ApiError(403, 'You cannot change this booking.');
    if (status !== 'cancelled') throw new ApiError(403, 'You can only cancel your own booking.');
    if (b.status === 'completed') throw new ApiError(400, 'Completed bookings cannot be cancelled.');
    await run("UPDATE bookings SET status = 'cancelled' WHERE id = ?", b.id);
  }
  const row = await get(`SELECT b.*, p.name AS pitch_name, u.display_name AS user_name FROM bookings b
    JOIN pitches p ON p.id = b.pitch_id JOIN users u ON u.id = b.user_id WHERE b.id = ?`, b.id);
  if (b.status !== row.status) await sendTelegramAlert(`Booking #${row.id} for ${row.user_name} changed to ${row.status}.`);
  return { booking: bookingOut(row) };
}

export const stadiumRoutes = [
  route('GET', '/api/pitches', listPitches),
  route('POST', '/api/pitches', createPitch, 'staff'),
  route('PATCH', '/api/pitches/:id', updatePitch, 'staff'),
  route('DELETE', '/api/pitches/:id', deletePitch, 'staff'),
  route('GET', '/api/pitches/:id/slots', pitchSlots),
  route('POST', '/api/bookings', createBooking, 'user'),
  route('GET', '/api/bookings', listBookings, 'user'),
  route('PATCH', '/api/bookings/:id', updateBooking, 'user')
];
