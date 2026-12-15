import { db } from '../db.js';
import {
  ApiError, getPitchBookingTotal, idParam, integer, oneOf, optionalText, requireRole, route, text
} from '../lib.js';

const pitchOut = (p) => ({
  id: p.id, name: p.name, kind: p.kind, surface: p.surface, pricePerHourCents: p.price_per_hour_cents,
  openHour: p.open_hour, closeHour: p.close_hour, image: p.image, active: !!p.active
});

const bookingOut = (b) => ({
  id: b.id, pitchId: b.pitch_id, pitchName: b.pitch_name || null, userId: b.user_id,
  userName: b.user_name || null, date: b.date, startHour: b.start_hour, hours: b.hours,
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

function listPitches(ctx) {
  const staff = ctx.user && ['staff', 'admin', 'owner'].includes(ctx.user.role);
  const all = staff && ctx.query.get('all') === '1';
  const rows = db.prepare(`SELECT * FROM pitches ${all ? '' : 'WHERE active = 1'} ORDER BY name`).all();
  return { pitches: rows.map(pitchOut) };
}

function createPitch(ctx) {
  requireRole(ctx.user, 'staff');
  const v = pitchValues(ctx.body);
  const info = db.prepare(`INSERT INTO pitches (name,kind,surface,price_per_hour_cents,open_hour,close_hour,image,active)
    VALUES (?,?,?,?,?,?,?,?)`).run(v.name, v.kind, v.surface, v.pricePerHourCents, v.openHour, v.closeHour, v.image, v.active);
  ctx.status = 201;
  return { pitch: pitchOut(db.prepare('SELECT * FROM pitches WHERE id = ?').get(Number(info.lastInsertRowid))) };
}

function updatePitch(ctx) {
  requireRole(ctx.user, 'staff');
  const p = db.prepare('SELECT * FROM pitches WHERE id = ?').get(idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Pitch not found.');
  const v = pitchValues(ctx.body, p);
  db.prepare(`UPDATE pitches SET name=?, kind=?, surface=?, price_per_hour_cents=?, open_hour=?, close_hour=?, image=?, active=? WHERE id=?`)
    .run(v.name, v.kind, v.surface, v.pricePerHourCents, v.openHour, v.closeHour, v.image, v.active, p.id);
  return { pitch: pitchOut(db.prepare('SELECT * FROM pitches WHERE id = ?').get(p.id)) };
}

function deletePitch(ctx) {
  requireRole(ctx.user, 'staff');
  const p = db.prepare('SELECT * FROM pitches WHERE id = ?').get(idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Pitch not found.');
  db.prepare('UPDATE pitches SET active = 0 WHERE id = ?').run(p.id);
  return { ok: true };
}

function pitchSlots(ctx) {
  const pitch = db.prepare('SELECT * FROM pitches WHERE id = ? AND active = 1').get(idParam(ctx.params.id));
  if (!pitch) throw new ApiError(404, 'Pitch not found.');
  const date = bookingDate(ctx.query.get('date') || new Date().toISOString().slice(0, 10));
  const booked = db.prepare(`SELECT start_hour, hours FROM bookings WHERE pitch_id = ? AND date = ? AND status != 'cancelled'`)
    .all(pitch.id, date);
  const slots = [];
  for (let hour = pitch.open_hour; hour < pitch.close_hour; hour++) {
    const available = !booked.some((b) => b.start_hour < hour + 1 && b.start_hour + b.hours > hour);
    slots.push({
      hour,
      label: `${String(hour).padStart(2, '0')}:00 - ${String(hour + 1).padStart(2, '0')}:00`,
      available,
      priceCents: pitch.price_per_hour_cents
    });
  }
  return { date, pitch: pitchOut(pitch), slots };
}

function createBooking(ctx) {
  const pitchId = integer(ctx.body.pitchId, 'Pitch', { min: 1 });
  const date = bookingDate(ctx.body.date);
  const startHour = integer(ctx.body.startHour, 'Start hour', { min: 0, max: 23 });
  const hours = integer(ctx.body.hours ?? 1, 'Hours', { min: 1, max: 4 });
  const note = optionalText(ctx.body.note, 'Note', { max: 300 });
  const { pitch, total } = getPitchBookingTotal(pitchId, startHour, hours);

  const conflict = db.prepare(`SELECT 1 FROM bookings WHERE pitch_id = ? AND date = ? AND status != 'cancelled'
    AND start_hour < ? AND start_hour + hours > ?`).get(pitch.id, date, startHour + hours, startHour);
  if (conflict) throw new ApiError(409, 'That time is already booked. Please pick another slot.');

  const info = db.prepare(`INSERT INTO bookings (pitch_id,user_id,date,start_hour,hours,total_cents,status,note,created_at)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(pitch.id, ctx.user.id, date, startHour, hours, total, 'pending', note, new Date().toISOString());
  ctx.status = 201;
  const row = db.prepare(`SELECT b.*, p.name AS pitch_name, u.display_name AS user_name FROM bookings b
    JOIN pitches p ON p.id = b.pitch_id JOIN users u ON u.id = b.user_id WHERE b.id = ?`).get(Number(info.lastInsertRowid));
  return { booking: bookingOut(row) };
}

function listBookings(ctx) {
  const staff = ['staff', 'admin', 'owner'].includes(ctx.user.role);
  const all = staff && ctx.query.get('all') === '1';
  const rows = all
    ? db.prepare(`SELECT b.*, p.name AS pitch_name, u.display_name AS user_name FROM bookings b
        JOIN pitches p ON p.id = b.pitch_id JOIN users u ON u.id = b.user_id ORDER BY b.date DESC, b.start_hour DESC LIMIT 300`).all()
    : db.prepare(`SELECT b.*, p.name AS pitch_name, u.display_name AS user_name FROM bookings b
        JOIN pitches p ON p.id = b.pitch_id JOIN users u ON u.id = b.user_id WHERE b.user_id = ? ORDER BY b.date DESC, b.start_hour DESC`).all(ctx.user.id);
  return { bookings: rows.map(bookingOut) };
}

function updateBooking(ctx) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(idParam(ctx.params.id));
  if (!b) throw new ApiError(404, 'Booking not found.');
  const staff = ['staff', 'admin', 'owner'].includes(ctx.user.role);
  const status = oneOf(ctx.body.status, 'Status', ['pending', 'confirmed', 'cancelled', 'completed']);

  if (staff) {
    if (b.status === 'cancelled' && status !== 'cancelled') throw new ApiError(400, 'Cancelled bookings cannot be reopened.');
    db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run(status, b.id);
  } else {
    if (b.user_id !== ctx.user.id) throw new ApiError(403, 'You cannot change this booking.');
    if (status !== 'cancelled') throw new ApiError(403, 'You can only cancel your own booking.');
    if (b.status === 'completed') throw new ApiError(400, 'Completed bookings cannot be cancelled.');
    db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(b.id);
  }
  const row = db.prepare(`SELECT b.*, p.name AS pitch_name, u.display_name AS user_name FROM bookings b
    JOIN pitches p ON p.id = b.pitch_id JOIN users u ON u.id = b.user_id WHERE b.id = ?`).get(b.id);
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
