import { get, run } from './db.js';
import { hashPassword } from './security.js';

export async function seed() {
  const existing = await get('SELECT COUNT(*) AS n FROM users');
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

  const pitches = [
    ['Sunny Arena', '11v11', 'Natural grass', 12000, 6, 23, '🏟️'],
    ['Sunny Court 7', '7v7', 'Artificial turf', 7000, 6, 23, '🥅'],
    ['Sunny Futsal', 'Futsal', 'Indoor court', 5000, 8, 22, '⚽']
  ];
  for (const p of pitches) {
    await run(`INSERT INTO pitches (name,kind,surface,price_per_hour_cents,open_hour,close_hour,image)
      VALUES (?,?,?,?,?,?,?)`, ...p);
  }

  const players = [
    ['Aloun Phommachanh', 'Sunny FC', 'Forward', 'Laos', 9, '⚡', 'Fast striker known for sharp runs behind the defence.'],
    ['Miguel Santos', 'Mekong United', 'Midfielder', 'Brazil', 8, '🎯', 'Playmaker with a great range of passing.'],
    ['Kenji Watanabe', 'Vientiane Warriors', 'Goalkeeper', 'Japan', 1, '🧤', 'Calm keeper and a specialist at penalties.'],
    ['Somsak Chaiyawan', 'Lanna City', 'Defender', 'Thailand', 4, '🛡️', 'Strong centre-back who leads by example.'],
    ['Daniel Okoro', 'Sunny FC', 'Winger', 'Nigeria', 11, '💨', 'Tricky winger who loves to take on full-backs.'],
    ['Phoutthasone K.', 'Mekong United', 'Defender', 'Laos', 5, '🧱', 'Reads the game well and never shies from a tackle.'],
    ['Arif Rahman', 'Vientiane Warriors', 'Forward', 'Malaysia', 10, '🔥', 'Creative forward with an eye for goal.'],
    ['Lucas Ferreira', 'Lanna City', 'Midfielder', 'Brazil', 6, '🎩', 'Box-to-box midfielder with endless energy.']
  ];
  for (const p of players) {
    await run(`INSERT INTO players (name,club,position,nationality,number,photo,bio,created_at)
      VALUES (?,?,?,?,?,?,?,?)`, ...p, now);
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

  await run('INSERT INTO comments (player_id,user_id,body,created_at) VALUES (?,?,?,?)', 1, fanId, 'What a season! Keep it up ⚡', now);
  await run('INSERT INTO comments (player_id,user_id,body,created_at) VALUES (?,?,?,?)', 2, ownerId, 'Best midfielder in the league right now.', now);
  await run('INSERT INTO reactions (player_id,user_id,type,created_at) VALUES (?,?,?,?)', 1, fanId, 'fire', now);
  await run('INSERT INTO reactions (player_id,user_id,type,created_at) VALUES (?,?,?,?)', 1, adminId, 'love', now);
  await run('INSERT INTO reactions (player_id,user_id,type,created_at) VALUES (?,?,?,?)', 2, ownerId, 'like', now);
}
