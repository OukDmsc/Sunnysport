import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './security.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const DB_PATH = process.env.DB_PATH || path.join(ROOT, 'data', 'sunny.db');
if (DB_PATH !== ':memory:') mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','staff','admin','owner')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  display_name TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  favorite_club TEXT NOT NULL DEFAULT '',
  facebook TEXT NOT NULL DEFAULT '',
  tiktok TEXT NOT NULL DEFAULT '',
  telegram TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  category TEXT NOT NULL DEFAULT 'Gear',
  image TEXT NOT NULL DEFAULT '',
  stock INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK (qty > 0),
  PRIMARY KEY (user_id, product_id)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','shipped','completed','cancelled')),
  total_cents INTEGER NOT NULL,
  contact_name TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER,
  name TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  qty INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pitches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'Football',
  surface TEXT NOT NULL DEFAULT 'Grass',
  price_per_hour_cents INTEGER NOT NULL CHECK (price_per_hour_cents >= 0),
  open_hour INTEGER NOT NULL DEFAULT 6,
  close_hour INTEGER NOT NULL DEFAULT 23,
  image TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pitch_id INTEGER NOT NULL REFERENCES pitches(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  date TEXT NOT NULL,
  start_hour INTEGER NOT NULL,
  hours INTEGER NOT NULL DEFAULT 1,
  total_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled','completed')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  club TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',
  nationality TEXT NOT NULL DEFAULT '',
  number INTEGER,
  photo TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reactions (
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('like','love','fire','wow','sad')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (player_id, user_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  description TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  logo TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS team_members (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','coach','leader')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_bookings_pitch_date ON bookings(pitch_id, date);
CREATE INDEX IF NOT EXISTS idx_comments_player ON comments(player_id);
CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`);

if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) seed();

function seed() {
  const now = new Date().toISOString();

  const insertUser = db.prepare(`INSERT INTO users
    (username,email,password_hash,role,display_name,avatar,bio,favorite_club,facebook,tiktok,telegram,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const addUser = (username, email, password, role, displayName, avatar, bio, club, fb, tt, tg) => Number(insertUser.run(
    username, email, hashPassword(password), role, displayName, avatar, bio, club, fb, tt, tg, now
  ).lastInsertRowid);

  const ownerId = addUser('owner', 'owner@sunny.club', 'SunnyOwner123!', 'owner', 'Sunny Owner', '☀️',
    'Founder of Sunny Sport Club. Building a home for players and fans.', 'Sunny FC', 'sunnyowner', '@sunnyowner', '@sunnyowner');
  const adminId = addUser('admin', 'admin@sunny.club', 'SunnyAdmin123!', 'admin', 'Nina Admin', '🦊',
    'Club administrator. Ask me about members, orders and bookings.', 'Sunny FC', 'nina.admin', '@ninaadmin', '@ninaadmin');
  const staffId = addUser('staff', 'staff@sunny.club', 'SunnyStaff123!', 'staff', 'Kai Staff', '🧢',
    'Shop and stadium staff. I keep the pitches and the store running.', 'Mekong United', 'kaistaff', '@kaistaff', '@kaistaff');
  const fanId = addUser('fan', 'fan@sunny.club', 'SunnyFan123!', 'user', 'Somchai Fan', '⚽',
    'Weekend striker. Sunny Strikers number 9.', 'Sunny FC', 'somchaifan', '@somchaifan', '@somchaifan');

  const insertProduct = db.prepare(`INSERT INTO products (name,description,price_cents,category,image,stock,created_at)
    VALUES (?,?,?,?,?,?,?)`);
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
  for (const p of products) insertProduct.run(...p, now);

  const insertPitch = db.prepare(`INSERT INTO pitches (name,kind,surface,price_per_hour_cents,open_hour,close_hour,image)
    VALUES (?,?,?,?,?,?,?)`);
  insertPitch.run('Sunny Arena', '11v11', 'Natural grass', 12000, 6, 23, '🏟️');
  insertPitch.run('Sunny Court 7', '7v7', 'Artificial turf', 7000, 6, 23, '🥅');
  insertPitch.run('Sunny Futsal', 'Futsal', 'Indoor court', 5000, 8, 22, '⚽');

  const insertPlayer = db.prepare(`INSERT INTO players (name,club,position,nationality,number,photo,bio,created_at)
    VALUES (?,?,?,?,?,?,?,?)`);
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
  for (const p of players) insertPlayer.run(...p, now);

  const insertTeam = db.prepare(`INSERT INTO teams (name,description,city,logo,created_by,created_at) VALUES (?,?,?,?,?,?)`);
  const insertMember = db.prepare(`INSERT INTO team_members (team_id,user_id,role,joined_at) VALUES (?,?,?,?)`);
  const t1 = Number(insertTeam.run('Sunny Strikers', 'Friendly amateur squad playing in the city league every weekend.', 'Vientiane', '⚡', fanId, now).lastInsertRowid);
  insertMember.run(t1, fanId, 'leader', now);
  insertMember.run(t1, staffId, 'coach', now);
  insertMember.run(t1, adminId, 'member', now);
  const t2 = Number(insertTeam.run('Mekong Dolphins', 'Competitive 7-a-side team. New players welcome.', 'Vientiane', '🐬', ownerId, now).lastInsertRowid);
  insertMember.run(t2, ownerId, 'leader', now);
  insertMember.run(t2, adminId, 'coach', now);

  const insertComment = db.prepare(`INSERT INTO comments (player_id,user_id,body,created_at) VALUES (?,?,?,?)`);
  insertComment.run(1, fanId, 'What a season! Keep it up ⚡', now);
  insertComment.run(2, ownerId, 'Best midfielder in the league right now.', now);
  const insertReaction = db.prepare(`INSERT INTO reactions (player_id,user_id,type,created_at) VALUES (?,?,?,?)`);
  insertReaction.run(1, fanId, 'fire', now);
  insertReaction.run(1, adminId, 'love', now);
  insertReaction.run(2, ownerId, 'like', now);
}
