import { get, run } from './db.js';
import { hashPassword } from './security.js';

export async function seed() {
  const existing = await get('SELECT COUNT(*) AS n FROM users');
  const nineAsidePitch = await get('SELECT id FROM pitches WHERE name = ?', 'Sunny Stadium 9v9');
  if (!nineAsidePitch) {
    await run(`INSERT INTO pitches (name,kind,surface,price_per_hour_cents,open_hour,close_hour,image)
      VALUES (?,?,?,?,?,?,?)`, 'Sunny Stadium 9v9', '9v9', 'Natural grass', 1000, 8, 21, '🏟️');
  }
  await run("UPDATE pitches SET active = 0 WHERE name IN ('Sunny Arena','Sunny Court 7','Sunny Futsal')");

  const privileged = [
    ['ddomm7', process.env.SUNNY_DEV_PASSWORD, 'dev'],
    ['makara', process.env.SUNNY_OWNER_PASSWORD, 'owner'],
    ['keooukdom', process.env.SUNNY_ADMIN_PASSWORD, 'admin']
  ];
  for (const [username, password, role] of privileged) {
    if (!password) continue;
    const current = await get('SELECT id FROM users WHERE username = ?', username);
    if (current) {
      await run('UPDATE users SET password_hash = ?, role = ?, email = NULL, status = ? WHERE id = ?',
        hashPassword(password), role, 'active', current.id);
    } else {
      await run(`INSERT INTO users
        (username,email,password_hash,role,display_name,status,created_at)
        VALUES (?,NULL,?,?,?, 'active',?)`,
      username, hashPassword(password), role, username, new Date().toISOString());
    }
  }
  if (existing.n > 0) return;

  const now = new Date().toISOString();

  const addUser = async (username, email, password, role, displayName, avatar, bio, club, fb, tt, tg) => {
    const info = await run(`INSERT INTO users
      (username,email,password_hash,role,display_name,avatar,bio,favorite_club,facebook,tiktok,telegram,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
      username, email, hashPassword(password), role, displayName, avatar, bio, club, fb, tt, tg, now);
    return info.rows[0].id;
  };

  const ownerId = await addUser('owner', 'owner@sunny.club', 'SunnyOwner123!', 'owner', 'Sunny Owner', '☀️',
    'Founder of Sunny Sport Club. Building a home for players and fans.', 'Sunny FC', 'sunnyowner', '@sunnyowner', '@sunnyowner');
  const adminId = await addUser('admin', 'admin@sunny.club', 'SunnyAdmin123!', 'admin', 'Nina Admin', '🦊',
    'Club administrator. Ask me about members, orders and bookings.', 'Sunny FC', 'nina.admin', '@ninaadmin', '@ninaadmin');
  const staffId = await addUser('staff', 'staff@sunny.club', 'SunnyStaff123!', 'staff', 'Kai Staff', '🧢',
    'Shop and stadium staff. I keep the pitches and the store running.', 'Mekong United', 'kaistaff', '@kaistaff', '@kaistaff');
  const fanId = await addUser('fan', 'fan@sunny.club', 'SunnyFan123!', 'user', 'Somchai Fan', '⚽',
    'Weekend striker. Sunny Strikers number 9.', 'Sunny FC', 'somchaifan', '@somchaifan', '@somchaifan');

  const products = [
    ['Sunny Home Jersey', 'Breathable yellow match jersey with the club crest.', 4500, 'Jerseys', '👕', 25],
    ['Sunny Away Jersey', 'Navy away kit, lightweight and quick-dry.', 4500, 'Jerseys', '👕', 18],
    ['Match Football', 'Size 5 match ball, hand-stitched.', 3200, 'Equipment', '⚽', 40],
    ['Training Football', 'Durable size 4 ball for daily training.', 2200, 'Equipment', '⚽', 35],
    ['Football Boots', 'Lightweight boots with firm-ground studs.', 6800, 'Equipment', '👟', 15],
    ['Shin Guards', 'Protective shin guards with ankle support.', 1200, 'Equipment', '🦵', 50],
    ['Sunny Cap', 'Club cap with embroidered sun logo.', 1800, 'Apparel', '🧢', 30],
    ['Team Shorts', 'Match shorts with side panels.', 2500, 'Apparel', '🩳', 28],
    ['Water Bottle 750ml', 'Insulated bottle that keeps drinks cold.', 1500, 'Accessories', '🥤', 60],
    ['Gym Bag', 'Large training bag with shoe compartment.', 3800, 'Accessories', '🎒', 12]
  ];
  for (const p of products) {
    await run(`INSERT INTO products (name,description,price_cents,category,image,stock,created_at)
      VALUES (?,?,?,?,?,?,?)`, ...p, now);
  }

  const addTeam = async (name, description, city, logo, createdBy) => {
    const info = await run('INSERT INTO teams (name,description,city,logo,created_by,created_at) VALUES (?,?,?,?,?,?) RETURNING id',
      name, description, city, logo, createdBy, now);
    return info.rows[0].id;
  };
  const addMember = (teamId, userId, role) =>
    run('INSERT INTO team_members (team_id,user_id,role,joined_at) VALUES (?,?,?,?)', teamId, userId, role, now);

  const t1 = await addTeam('Sunny Strikers', 'Friendly amateur squad playing in the city league every weekend.', 'Vientiane', '⚡', fanId);
  await addMember(t1, fanId, 'leader');
  await addMember(t1, staffId, 'coach');
  await addMember(t1, adminId, 'member');
  const t2 = await addTeam('Mekong Dolphins', 'Competitive 7-a-side team. New players welcome.', 'Vientiane', '🐬', ownerId);
  await addMember(t2, ownerId, 'leader');
  await addMember(t2, adminId, 'coach');
}
