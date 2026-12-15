import { db } from '../db.js';
import {
  ApiError, idParam, integer, oneOf, optionalText, requireRole, ROLE_RANK, route, text
} from '../lib.js';

const REACTIONS = ['like', 'love', 'fire', 'wow', 'sad'];
const emptyReactions = () => ({ like: 0, love: 0, fire: 0, wow: 0, sad: 0 });

function reactionSummary(playerId, userId) {
  const reactions = emptyReactions();
  for (const r of db.prepare('SELECT type, COUNT(*) AS n FROM reactions WHERE player_id = ? GROUP BY type').all(playerId)) {
    reactions[r.type] = r.n;
  }
  const mine = userId ? db.prepare('SELECT type FROM reactions WHERE player_id = ? AND user_id = ?').get(playerId, userId) : null;
  return {
    reactions,
    total: Object.values(reactions).reduce((a, b) => a + b, 0),
    myReaction: mine?.type || null
  };
}

const playerOut = (p) => ({
  id: p.id, name: p.name, club: p.club, position: p.position, nationality: p.nationality,
  number: p.number, photo: p.photo, bio: p.bio, createdAt: p.created_at
});

function listPlayers(ctx) {
  const q = String(ctx.query.get('q') || '').trim();
  const club = String(ctx.query.get('club') || '').trim();
  const where = [];
  const args = [];
  if (q) { where.push('(name LIKE ? OR club LIKE ? OR position LIKE ? OR nationality LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  if (club) { where.push('club = ?'); args.push(club); }
  const rows = db.prepare(`SELECT * FROM players ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name`).all(...args);

  const reactionRows = db.prepare('SELECT player_id, type, COUNT(*) AS n FROM reactions GROUP BY player_id, type').all();
  const commentRows = db.prepare('SELECT player_id, COUNT(*) AS n FROM comments GROUP BY player_id').all();
  const mineRows = ctx.user ? db.prepare('SELECT player_id, type FROM reactions WHERE user_id = ?').all(ctx.user.id) : [];
  const byPlayer = new Map();
  for (const r of reactionRows) {
    if (!byPlayer.has(r.player_id)) byPlayer.set(r.player_id, { reactions: emptyReactions(), total: 0, myReaction: null, commentCount: 0 });
    const entry = byPlayer.get(r.player_id);
    entry.reactions[r.type] = r.n;
    entry.total += r.n;
  }
  for (const r of commentRows) {
    if (!byPlayer.has(r.player_id)) byPlayer.set(r.player_id, { reactions: emptyReactions(), total: 0, myReaction: null, commentCount: 0 });
    byPlayer.get(r.player_id).commentCount = r.n;
  }
  for (const r of mineRows) if (byPlayer.has(r.player_id)) byPlayer.get(r.player_id).myReaction = r.type;
  const clubs = [...new Set(db.prepare("SELECT DISTINCT club FROM players WHERE club != '' ORDER BY club").all().map((r) => r.club))];
  const players = rows.map((p) => ({
    ...playerOut(p),
    ...(byPlayer.get(p.id) || { reactions: emptyReactions(), total: 0, myReaction: null, commentCount: 0 })
  }));
  return { players, clubs };
}

function getPlayer(ctx) {
  const p = db.prepare('SELECT * FROM players WHERE id = ?').get(idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Player not found.');
  const comments = db.prepare(`SELECT c.id, c.body, c.created_at, u.id AS user_id, u.display_name, u.avatar
    FROM comments c JOIN users u ON u.id = c.user_id WHERE c.player_id = ? ORDER BY c.id DESC LIMIT 200`).all(p.id)
    .map((c) => ({
      id: c.id, body: c.body, createdAt: c.created_at,
      user: { id: c.user_id, displayName: c.display_name, avatar: c.avatar }
    }));
  return { player: { ...playerOut(p), ...reactionSummary(p.id, ctx.user?.id) }, comments };
}

function playerValues(body, existing = null) {
  const base = existing ?? { name: '', club: '', position: '', nationality: '', number: null, photo: '', bio: '' };
  const number = body.number === undefined || body.number === '' || body.number === null
    ? base.number
    : integer(body.number, 'Shirt number', { min: 0, max: 999 });
  return {
    name: body.name !== undefined ? text(body.name, 'Player name', { max: 100 }) : base.name,
    club: body.club !== undefined ? optionalText(body.club, 'Club', { max: 100 }) : base.club,
    position: body.position !== undefined ? optionalText(body.position, 'Position', { max: 40 }) : base.position,
    nationality: body.nationality !== undefined ? optionalText(body.nationality, 'Nationality', { max: 60 }) : base.nationality,
    number,
    photo: body.photo !== undefined ? optionalText(body.photo, 'Photo', { max: 500 }) : base.photo,
    bio: body.bio !== undefined ? optionalText(body.bio, 'Bio', { max: 1000 }) : base.bio
  };
}

function createPlayer(ctx) {
  requireRole(ctx.user, 'staff');
  const v = playerValues(ctx.body);
  const info = db.prepare(`INSERT INTO players (name,club,position,nationality,number,photo,bio,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(v.name, v.club, v.position, v.nationality, v.number, v.photo, v.bio, new Date().toISOString());
  ctx.status = 201;
  return { player: { ...playerOut(db.prepare('SELECT * FROM players WHERE id = ?').get(Number(info.lastInsertRowid))), ...reactionSummary(Number(info.lastInsertRowid), ctx.user.id) } };
}

function updatePlayer(ctx) {
  requireRole(ctx.user, 'staff');
  const p = db.prepare('SELECT * FROM players WHERE id = ?').get(idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Player not found.');
  const v = playerValues(ctx.body, p);
  db.prepare(`UPDATE players SET name=?, club=?, position=?, nationality=?, number=?, photo=?, bio=? WHERE id=?`)
    .run(v.name, v.club, v.position, v.nationality, v.number, v.photo, v.bio, p.id);
  return { player: { ...playerOut(db.prepare('SELECT * FROM players WHERE id = ?').get(p.id)), ...reactionSummary(p.id, ctx.user.id) } };
}

function deletePlayer(ctx) {
  requireRole(ctx.user, 'staff');
  const p = db.prepare('SELECT * FROM players WHERE id = ?').get(idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Player not found.');
  db.prepare('DELETE FROM players WHERE id = ?').run(p.id);
  return { ok: true };
}

function react(ctx) {
  const playerId = idParam(ctx.params.id);
  const player = db.prepare('SELECT id FROM players WHERE id = ?').get(playerId);
  if (!player) throw new ApiError(404, 'Player not found.');
  const type = oneOf(ctx.body.type, 'Reaction', REACTIONS);
  const existing = db.prepare('SELECT type FROM reactions WHERE player_id = ? AND user_id = ?').get(playerId, ctx.user.id);
  if (existing?.type === type) {
    db.prepare('DELETE FROM reactions WHERE player_id = ? AND user_id = ?').run(playerId, ctx.user.id);
  } else if (existing) {
    db.prepare('UPDATE reactions SET type = ?, created_at = ? WHERE player_id = ? AND user_id = ?')
      .run(type, new Date().toISOString(), playerId, ctx.user.id);
  } else {
    db.prepare('INSERT INTO reactions (player_id,user_id,type,created_at) VALUES (?,?,?,?)')
      .run(playerId, ctx.user.id, type, new Date().toISOString());
  }
  return reactionSummary(playerId, ctx.user.id);
}

function addComment(ctx) {
  const playerId = idParam(ctx.params.id);
  const player = db.prepare('SELECT id FROM players WHERE id = ?').get(playerId);
  if (!player) throw new ApiError(404, 'Player not found.');
  const body = text(ctx.body.body, 'Comment', { max: 500 });
  const info = db.prepare('INSERT INTO comments (player_id,user_id,body,created_at) VALUES (?,?,?,?)')
    .run(playerId, ctx.user.id, body, new Date().toISOString());
  const c = db.prepare(`SELECT c.id, c.body, c.created_at, u.id AS user_id, u.display_name, u.avatar
    FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`).get(Number(info.lastInsertRowid));
  ctx.status = 201;
  return {
    comment: {
      id: c.id, body: c.body, createdAt: c.created_at,
      user: { id: c.user_id, displayName: c.display_name, avatar: c.avatar }
    }
  };
}

function deleteComment(ctx) {
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(idParam(ctx.params.id));
  if (!c) throw new ApiError(404, 'Comment not found.');
  if (c.user_id !== ctx.user.id && ROLE_RANK[ctx.user.role] < ROLE_RANK.staff) {
    throw new ApiError(403, 'You cannot delete this comment.');
  }
  db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
  return { ok: true };
}

/* ------------------------------- Teams ------------------------------- */

const TEAM_SQL = `SELECT t.*,
  (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.id) AS member_count,
  (SELECT u.display_name FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = t.id AND m.role = 'leader' LIMIT 1) AS leader_name,
  (SELECT u.display_name FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = t.id AND m.role = 'coach' LIMIT 1) AS coach_name
  FROM teams t`;

const teamOut = (t) => ({
  id: t.id, name: t.name, description: t.description, city: t.city, logo: t.logo,
  createdBy: t.created_by, createdAt: t.created_at, memberCount: t.member_count ?? 0,
  leaderName: t.leader_name || null, coachName: t.coach_name || null
});

function teamDetail(teamId, userId) {
  const t = db.prepare(`${TEAM_SQL} WHERE t.id = ?`).get(teamId);
  if (!t) throw new ApiError(404, 'Team not found.');
  const members = db.prepare(`SELECT m.role, m.joined_at, u.id, u.username, u.display_name, u.avatar
    FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ?
    ORDER BY CASE m.role WHEN 'leader' THEN 0 WHEN 'coach' THEN 1 ELSE 2 END, u.display_name`).all(teamId)
    .map((m) => ({
      userId: m.id, username: m.username, displayName: m.display_name, avatar: m.avatar,
      role: m.role, joinedAt: m.joined_at
    }));
  const mine = userId ? members.find((m) => m.userId === userId) : null;
  return { team: teamOut(t), members, myRole: mine?.role || null };
}

function listTeams(ctx) {
  const q = String(ctx.query.get('q') || '').trim();
  const rows = q
    ? db.prepare(`${TEAM_SQL} WHERE t.name LIKE ? OR t.city LIKE ? OR t.description LIKE ? ORDER BY t.name`).all(`%${q}%`, `%${q}%`, `%${q}%`)
    : db.prepare(`${TEAM_SQL} ORDER BY t.name`).all();
  const mine = ctx.user ? db.prepare(`SELECT t.id, t.name, t.logo, m.role FROM team_members m
    JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? ORDER BY t.name`).all(ctx.user.id) : [];
  return { teams: rows.map(teamOut), myTeams: mine };
}

function getTeam(ctx) {
  return teamDetail(idParam(ctx.params.id), ctx.user?.id);
}

function createTeam(ctx) {
  const name = text(ctx.body.name, 'Team name', { min: 3, max: 60 });
  const description = optionalText(ctx.body.description, 'Description', { max: 500 });
  const city = optionalText(ctx.body.city, 'City', { max: 80 });
  const logo = optionalText(ctx.body.logo, 'Logo', { max: 500 }) || '⚽';
  if (db.prepare('SELECT 1 FROM teams WHERE name = ?').get(name)) throw new ApiError(409, 'A team with that name already exists.');
  const now = new Date().toISOString();
  const info = db.prepare('INSERT INTO teams (name,description,city,logo,created_by,created_at) VALUES (?,?,?,?,?,?)')
    .run(name, description, city, logo, ctx.user.id, now);
  const teamId = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO team_members (team_id,user_id,role,joined_at) VALUES (?,?,?,?)').run(teamId, ctx.user.id, 'leader', now);
  ctx.status = 201;
  return teamDetail(teamId, ctx.user.id);
}

function joinTeam(ctx) {
  const teamId = idParam(ctx.params.id);
  const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
  if (!team) throw new ApiError(404, 'Team not found.');
  const existing = db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, ctx.user.id);
  if (existing) throw new ApiError(409, 'You are already in this team.');
  const count = db.prepare('SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?').get(teamId).n;
  if (count >= 40) throw new ApiError(400, 'This team is full (40 members).');
  db.prepare('INSERT INTO team_members (team_id,user_id,role,joined_at) VALUES (?,?,?,?)')
    .run(teamId, ctx.user.id, 'member', new Date().toISOString());
  return teamDetail(teamId, ctx.user.id);
}

function leaveTeam(ctx) {
  const teamId = idParam(ctx.params.id);
  const mine = db.prepare('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, ctx.user.id);
  if (!mine) throw new ApiError(404, 'You are not in this team.');
  const count = db.prepare('SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?').get(teamId).n;
  if (mine.role === 'leader' && count > 1) {
    throw new ApiError(400, 'Transfer the leader role to another member before leaving.');
  }
  db.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').run(teamId, ctx.user.id);
  if (count === 1) db.prepare('DELETE FROM teams WHERE id = ?').run(teamId);
  return { left: true };
}

function updateTeam(ctx) {
  const teamId = idParam(ctx.params.id);
  const mine = db.prepare('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, ctx.user.id);
  if (mine?.role !== 'leader' && ROLE_RANK[ctx.user.role] < ROLE_RANK.admin) throw new ApiError(403, 'Only the team leader can edit this team.');
  const t = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
  if (!t) throw new ApiError(404, 'Team not found.');
  const name = ctx.body.name !== undefined ? text(ctx.body.name, 'Team name', { min: 3, max: 60 }) : t.name;
  if (name !== t.name && db.prepare('SELECT 1 FROM teams WHERE name = ?').get(name)) throw new ApiError(409, 'A team with that name already exists.');
  const description = ctx.body.description !== undefined ? optionalText(ctx.body.description, 'Description', { max: 500 }) : t.description;
  const city = ctx.body.city !== undefined ? optionalText(ctx.body.city, 'City', { max: 80 }) : t.city;
  const logo = ctx.body.logo !== undefined ? optionalText(ctx.body.logo, 'Logo', { max: 500 }) : t.logo;
  db.prepare('UPDATE teams SET name=?, description=?, city=?, logo=? WHERE id=?').run(name, description, city, logo, teamId);
  return teamDetail(teamId, ctx.user.id);
}

function deleteTeam(ctx) {
  const teamId = idParam(ctx.params.id);
  const team = db.prepare('SELECT * FROM teams WHERE id = ?').get(teamId);
  if (!team) throw new ApiError(404, 'Team not found.');
  const mine = db.prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, ctx.user.id);
  if (mine?.role !== 'leader' && ROLE_RANK[ctx.user.role] < ROLE_RANK.admin) throw new ApiError(403, 'Only the team leader or an admin can delete this team.');
  db.prepare('DELETE FROM teams WHERE id = ?').run(teamId);
  return { ok: true };
}

function setMemberRole(ctx) {
  const teamId = idParam(ctx.params.id);
  const targetId = idParam(ctx.params.userId);
  const mine = db.prepare('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, ctx.user.id);
  if (mine?.role !== 'leader') throw new ApiError(403, 'Only the team leader can change member roles.');
  const target = db.prepare('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, targetId);
  if (!target) throw new ApiError(404, 'That user is not in this team.');
  const role = oneOf(ctx.body.role, 'Role', ['member', 'coach', 'leader']);
  if (role === 'leader' && targetId !== ctx.user.id) {
    db.exec('BEGIN');
    try {
      db.prepare("UPDATE team_members SET role = 'member' WHERE team_id = ? AND role = 'leader'").run(teamId);
      db.prepare('UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?').run(role, teamId, targetId);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
  } else {
    db.prepare('UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?').run(role, teamId, targetId);
  }
  return teamDetail(teamId, ctx.user.id);
}

function removeMember(ctx) {
  const teamId = idParam(ctx.params.id);
  const targetId = idParam(ctx.params.userId);
  const mine = db.prepare('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, ctx.user.id);
  if (mine?.role !== 'leader') throw new ApiError(403, 'Only the team leader can remove members.');
  if (targetId === ctx.user.id) throw new ApiError(400, 'Use the leave option to leave this team.');
  const target = db.prepare('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, targetId);
  if (!target) throw new ApiError(404, 'That user is not in this team.');
  db.prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').run(teamId, targetId);
  return teamDetail(teamId, ctx.user.id);
}

export const communityRoutes = [
  route('GET', '/api/players', listPlayers),
  route('GET', '/api/players/:id', getPlayer),
  route('POST', '/api/players', createPlayer, 'staff'),
  route('PATCH', '/api/players/:id', updatePlayer, 'staff'),
  route('DELETE', '/api/players/:id', deletePlayer, 'staff'),
  route('POST', '/api/players/:id/reactions', react, 'user'),
  route('POST', '/api/players/:id/comments', addComment, 'user'),
  route('DELETE', '/api/comments/:id', deleteComment, 'user'),
  route('GET', '/api/teams', listTeams),
  route('GET', '/api/teams/:id', getTeam),
  route('POST', '/api/teams', createTeam, 'user'),
  route('PATCH', '/api/teams/:id', updateTeam, 'user'),
  route('DELETE', '/api/teams/:id', deleteTeam, 'user'),
  route('POST', '/api/teams/:id/join', joinTeam, 'user'),
  route('POST', '/api/teams/:id/leave', leaveTeam, 'user'),
  route('PATCH', '/api/teams/:id/members/:userId', setMemberRole, 'user'),
  route('DELETE', '/api/teams/:id/members/:userId', removeMember, 'user')
];
