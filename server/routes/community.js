import { all, get, run, tx } from '../db.js';
import {
  ApiError, idParam, integer, oneOf, optionalText, requireRole, ROLE_RANK, route, text
} from '../lib.js';

const REACTIONS = ['like', 'love', 'fire', 'wow', 'sad'];
const emptyReactions = () => ({ like: 0, love: 0, fire: 0, wow: 0, sad: 0 });

async function reactionSummary(playerId, userId) {
  const reactions = emptyReactions();
  for (const r of await all('SELECT type, COUNT(*) AS n FROM reactions WHERE player_id = ? GROUP BY type', playerId)) {
    reactions[r.type] = r.n;
  }
  const mine = userId ? await get('SELECT type FROM reactions WHERE player_id = ? AND user_id = ?', playerId, userId) : null;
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

async function listPlayers(ctx) {
  const q = String(ctx.query.get('q') || '').trim();
  const club = String(ctx.query.get('club') || '').trim();
  const where = [];
  const args = [];
  if (q) { where.push('(name ILIKE ? OR club ILIKE ? OR position ILIKE ? OR nationality ILIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  if (club) { where.push('club = ?'); args.push(club); }
  const rows = await all(`SELECT * FROM players ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name`, ...args);

  const reactionRows = await all('SELECT player_id, type, COUNT(*) AS n FROM reactions GROUP BY player_id, type');
  const commentRows = await all('SELECT player_id, COUNT(*) AS n FROM comments GROUP BY player_id');
  const mineRows = ctx.user ? await all('SELECT player_id, type FROM reactions WHERE user_id = ?', ctx.user.id) : [];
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
  const clubs = [...new Set((await all("SELECT DISTINCT club FROM players WHERE club != '' ORDER BY club")).map((r) => r.club))];
  const players = rows.map((p) => ({
    ...playerOut(p),
    ...(byPlayer.get(p.id) || { reactions: emptyReactions(), total: 0, myReaction: null, commentCount: 0 })
  }));
  return { players, clubs };
}

async function getPlayer(ctx) {
  const p = await get('SELECT * FROM players WHERE id = ?', idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Player not found.');
  const comments = (await all(`SELECT c.id, c.body, c.created_at, u.id AS user_id, u.display_name, u.avatar
    FROM comments c JOIN users u ON u.id = c.user_id WHERE c.player_id = ? ORDER BY c.id DESC LIMIT 200`, p.id))
    .map((c) => ({
      id: c.id, body: c.body, createdAt: c.created_at,
      user: { id: c.user_id, displayName: c.display_name, avatar: c.avatar }
    }));
  return { player: { ...playerOut(p), ...(await reactionSummary(p.id, ctx.user?.id)) }, comments };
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

async function createPlayer(ctx) {
  requireRole(ctx.user, 'staff');
  const v = playerValues(ctx.body);
  const player = await get(`INSERT INTO players (name,club,position,nationality,number,photo,bio,created_at)
    VALUES (?,?,?,?,?,?,?,?) RETURNING *`, v.name, v.club, v.position, v.nationality, v.number, v.photo, v.bio, new Date().toISOString());
  ctx.status = 201;
  return { player: { ...playerOut(player), ...(await reactionSummary(player.id, ctx.user.id)) } };
}

async function updatePlayer(ctx) {
  requireRole(ctx.user, 'staff');
  const p = await get('SELECT * FROM players WHERE id = ?', idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Player not found.');
  const v = playerValues(ctx.body, p);
  const player = await get(`UPDATE players SET name=?, club=?, position=?, nationality=?, number=?, photo=?, bio=? WHERE id=? RETURNING *`,
    v.name, v.club, v.position, v.nationality, v.number, v.photo, v.bio, p.id);
  return { player: { ...playerOut(player), ...(await reactionSummary(p.id, ctx.user.id)) } };
}

async function deletePlayer(ctx) {
  requireRole(ctx.user, 'staff');
  const p = await get('SELECT * FROM players WHERE id = ?', idParam(ctx.params.id));
  if (!p) throw new ApiError(404, 'Player not found.');
  await run('DELETE FROM players WHERE id = ?', p.id);
  return { ok: true };
}

async function react(ctx) {
  const playerId = idParam(ctx.params.id);
  const player = await get('SELECT id FROM players WHERE id = ?', playerId);
  if (!player) throw new ApiError(404, 'Player not found.');
  const type = oneOf(ctx.body.type, 'Reaction', REACTIONS);
  const existing = await get('SELECT type FROM reactions WHERE player_id = ? AND user_id = ?', playerId, ctx.user.id);
  if (existing?.type === type) {
    await run('DELETE FROM reactions WHERE player_id = ? AND user_id = ?', playerId, ctx.user.id);
  } else if (existing) {
    await run('UPDATE reactions SET type = ?, created_at = ? WHERE player_id = ? AND user_id = ?',
      type, new Date().toISOString(), playerId, ctx.user.id);
  } else {
    await run('INSERT INTO reactions (player_id,user_id,type,created_at) VALUES (?,?,?,?)',
      playerId, ctx.user.id, type, new Date().toISOString());
  }
  return reactionSummary(playerId, ctx.user.id);
}

async function addComment(ctx) {
  const playerId = idParam(ctx.params.id);
  const player = await get('SELECT id FROM players WHERE id = ?', playerId);
  if (!player) throw new ApiError(404, 'Player not found.');
  const body = text(ctx.body.body, 'Comment', { max: 500 });
  const inserted = await get('INSERT INTO comments (player_id,user_id,body,created_at) VALUES (?,?,?,?) RETURNING id',
    playerId, ctx.user.id, body, new Date().toISOString());
  const c = await get(`SELECT c.id, c.body, c.created_at, u.id AS user_id, u.display_name, u.avatar
    FROM comments c JOIN users u ON u.id = c.user_id WHERE c.id = ?`, inserted.id);
  ctx.status = 201;
  return {
    comment: {
      id: c.id, body: c.body, createdAt: c.created_at,
      user: { id: c.user_id, displayName: c.display_name, avatar: c.avatar }
    }
  };
}

async function deleteComment(ctx) {
  const c = await get('SELECT * FROM comments WHERE id = ?', idParam(ctx.params.id));
  if (!c) throw new ApiError(404, 'Comment not found.');
  if (c.user_id !== ctx.user.id && ROLE_RANK[ctx.user.role] < ROLE_RANK.staff) {
    throw new ApiError(403, 'You cannot delete this comment.');
  }
  await run('DELETE FROM comments WHERE id = ?', c.id);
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

async function teamDetail(teamId, userId) {
  const t = await get(`${TEAM_SQL} WHERE t.id = ?`, teamId);
  if (!t) throw new ApiError(404, 'Team not found.');
  const members = (await all(`SELECT m.role, m.joined_at, u.id, u.username, u.display_name, u.avatar
    FROM team_members m JOIN users u ON u.id = m.user_id WHERE m.team_id = ?
    ORDER BY CASE m.role WHEN 'leader' THEN 0 WHEN 'coach' THEN 1 ELSE 2 END, u.display_name`, teamId))
    .map((m) => ({
      userId: m.id, username: m.username, displayName: m.display_name, avatar: m.avatar,
      role: m.role, joinedAt: m.joined_at
    }));
  const mine = userId ? members.find((m) => m.userId === userId) : null;
  return { team: teamOut(t), members, myRole: mine?.role || null };
}

async function listTeams(ctx) {
  const q = String(ctx.query.get('q') || '').trim();
  const rows = q
    ? await all(`${TEAM_SQL} WHERE t.name ILIKE ? OR t.city ILIKE ? OR t.description ILIKE ? ORDER BY t.name`, `%${q}%`, `%${q}%`, `%${q}%`)
    : await all(`${TEAM_SQL} ORDER BY t.name`);
  const mine = ctx.user ? await all(`SELECT t.id, t.name, t.logo, m.role FROM team_members m
    JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? ORDER BY t.name`, ctx.user.id) : [];
  return { teams: rows.map(teamOut), myTeams: mine };
}

async function getTeam(ctx) {
  return teamDetail(idParam(ctx.params.id), ctx.user?.id);
}

async function createTeam(ctx) {
  const name = text(ctx.body.name, 'Team name', { min: 3, max: 60 });
  const description = optionalText(ctx.body.description, 'Description', { max: 500 });
  const city = optionalText(ctx.body.city, 'City', { max: 80 });
  const logo = optionalText(ctx.body.logo, 'Logo', { max: 500 }) || '⚽';
  if (await get('SELECT 1 FROM teams WHERE name = ?', name)) throw new ApiError(409, 'A team with that name already exists.');
  const now = new Date().toISOString();
  const team = await get('INSERT INTO teams (name,description,city,logo,created_by,created_at) VALUES (?,?,?,?,?,?) RETURNING id',
    name, description, city, logo, ctx.user.id, now);
  await run('INSERT INTO team_members (team_id,user_id,role,joined_at) VALUES (?,?,?,?)', team.id, ctx.user.id, 'leader', now);
  ctx.status = 201;
  return teamDetail(team.id, ctx.user.id);
}

async function joinTeam(ctx) {
  const teamId = idParam(ctx.params.id);
  const team = await get('SELECT * FROM teams WHERE id = ?', teamId);
  if (!team) throw new ApiError(404, 'Team not found.');
  const existing = await get('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?', teamId, ctx.user.id);
  if (existing) throw new ApiError(409, 'You are already in this team.');
  const count = (await get('SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?', teamId)).n;
  if (count >= 40) throw new ApiError(400, 'This team is full (40 members).');
  await run('INSERT INTO team_members (team_id,user_id,role,joined_at) VALUES (?,?,?,?)', teamId, ctx.user.id, 'member', new Date().toISOString());
  return teamDetail(teamId, ctx.user.id);
}

async function leaveTeam(ctx) {
  const teamId = idParam(ctx.params.id);
  const mine = await get('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?', teamId, ctx.user.id);
  if (!mine) throw new ApiError(404, 'You are not in this team.');
  const count = (await get('SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?', teamId)).n;
  if (mine.role === 'leader' && count > 1) {
    throw new ApiError(400, 'Transfer the leader role to another member before leaving.');
  }
  await run('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', teamId, ctx.user.id);
  if (count === 1) await run('DELETE FROM teams WHERE id = ?', teamId);
  return { left: true };
}

async function updateTeam(ctx) {
  const teamId = idParam(ctx.params.id);
  const mine = await get('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?', teamId, ctx.user.id);
  if (mine?.role !== 'leader' && ROLE_RANK[ctx.user.role] < ROLE_RANK.admin) throw new ApiError(403, 'Only the team leader can edit this team.');
  const t = await get('SELECT * FROM teams WHERE id = ?', teamId);
  if (!t) throw new ApiError(404, 'Team not found.');
  const name = ctx.body.name !== undefined ? text(ctx.body.name, 'Team name', { min: 3, max: 60 }) : t.name;
  if (name !== t.name && await get('SELECT 1 FROM teams WHERE name = ?', name)) throw new ApiError(409, 'A team with that name already exists.');
  const description = ctx.body.description !== undefined ? optionalText(ctx.body.description, 'Description', { max: 500 }) : t.description;
  const city = ctx.body.city !== undefined ? optionalText(ctx.body.city, 'City', { max: 80 }) : t.city;
  const logo = ctx.body.logo !== undefined ? optionalText(ctx.body.logo, 'Logo', { max: 500 }) : t.logo;
  await run('UPDATE teams SET name=?, description=?, city=?, logo=? WHERE id=?', name, description, city, logo, teamId);
  return teamDetail(teamId, ctx.user.id);
}

async function deleteTeam(ctx) {
  const teamId = idParam(ctx.params.id);
  const team = await get('SELECT * FROM teams WHERE id = ?', teamId);
  if (!team) throw new ApiError(404, 'Team not found.');
  const mine = await get('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?', teamId, ctx.user.id);
  if (mine?.role !== 'leader' && ROLE_RANK[ctx.user.role] < ROLE_RANK.admin) throw new ApiError(403, 'Only the team leader or an admin can delete this team.');
  await run('DELETE FROM teams WHERE id = ?', teamId);
  return { ok: true };
}

async function setMemberRole(ctx) {
  const teamId = idParam(ctx.params.id);
  const targetId = idParam(ctx.params.userId);
  const mine = await get('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?', teamId, ctx.user.id);
  if (mine?.role !== 'leader') throw new ApiError(403, 'Only the team leader can change member roles.');
  const target = await get('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?', teamId, targetId);
  if (!target) throw new ApiError(404, 'That user is not in this team.');
  const role = oneOf(ctx.body.role, 'Role', ['member', 'coach', 'leader']);
  if (role === 'leader' && targetId !== ctx.user.id) {
    await tx(async (t) => {
      await t.run("UPDATE team_members SET role = 'member' WHERE team_id = ? AND role = 'leader'", teamId);
      await t.run('UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?', role, teamId, targetId);
    });
  } else {
    await run('UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ?', role, teamId, targetId);
  }
  return teamDetail(teamId, ctx.user.id);
}

async function removeMember(ctx) {
  const teamId = idParam(ctx.params.id);
  const targetId = idParam(ctx.params.userId);
  const mine = await get('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?', teamId, ctx.user.id);
  if (mine?.role !== 'leader') throw new ApiError(403, 'Only the team leader can remove members.');
  if (targetId === ctx.user.id) throw new ApiError(400, 'Use the leave option to leave this team.');
  const target = await get('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?', teamId, targetId);
  if (!target) throw new ApiError(404, 'That user is not in this team.');
  await run('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', teamId, targetId);
  return teamDetail(teamId, ctx.user.id);
}

/* --------------------------- Team requests --------------------------- */

const requestOut = (r) => ({
  id: r.id, userId: r.user_id, userName: r.user_name || null, name: r.name,
  description: r.description, city: r.city, logo: r.logo, status: r.status, note: r.note,
  reviewerName: r.reviewer_name || null, createdAt: r.created_at, reviewedAt: r.reviewed_at
});

const REQUEST_SQL = `SELECT r.*, u.display_name AS user_name, v.display_name AS reviewer_name
  FROM team_requests r JOIN users u ON u.id = r.user_id LEFT JOIN users v ON v.id = r.reviewed_by`;

async function createTeamRequest(ctx) {
  const name = text(ctx.body.name, 'Team name', { min: 3, max: 60 });
  const description = optionalText(ctx.body.description, 'Description', { max: 500 });
  const city = optionalText(ctx.body.city, 'City', { max: 80 });
  const logo = optionalText(ctx.body.logo, 'Logo', { max: 500 }) || '⚽';
  if (await get('SELECT 1 FROM teams WHERE name = ?', name)) throw new ApiError(409, 'A team with that name already exists.');
  if (await get("SELECT 1 FROM team_requests WHERE user_id = ? AND status = 'pending'", ctx.user.id)) {
    throw new ApiError(409, 'You already have a pending team request.');
  }
  const created = await get(`INSERT INTO team_requests (user_id,name,description,city,logo,created_at)
    VALUES (?,?,?,?,?,?) RETURNING id`, ctx.user.id, name, description, city, logo, new Date().toISOString());
  ctx.status = 201;
  return { request: requestOut(await get(`${REQUEST_SQL} WHERE r.id = ?`, created.id)) };
}

async function listTeamRequests(ctx) {
  const staff = ROLE_RANK[ctx.user.role] >= ROLE_RANK.staff;
  const showAll = staff && ctx.query.get('all') === '1';
  const rows = showAll
    ? await all(`${REQUEST_SQL} ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.id DESC LIMIT 200`)
    : await all(`${REQUEST_SQL} WHERE r.user_id = ? ORDER BY r.id DESC`, ctx.user.id);
  return { requests: rows.map(requestOut) };
}

async function updateTeamRequest(ctx) {
  requireRole(ctx.user, 'staff');
  const request = await get('SELECT * FROM team_requests WHERE id = ?', idParam(ctx.params.id));
  if (!request) throw new ApiError(404, 'Team request not found.');
  if (request.status !== 'pending') throw new ApiError(400, 'This request has already been reviewed.');
  const status = oneOf(ctx.body.status, 'Status', ['approved', 'rejected']);
  const note = optionalText(ctx.body.note, 'Note', { max: 300 });
  let teamId = null;

  if (status === 'approved') {
    if (await get('SELECT 1 FROM teams WHERE name = ?', request.name)) throw new ApiError(409, 'A team with that name already exists.');
    teamId = await tx(async (t) => {
      const now = new Date().toISOString();
      const team = await t.get(`INSERT INTO teams (name,description,city,logo,created_by,created_at)
        VALUES (?,?,?,?,?,?) RETURNING id`, request.name, request.description, request.city, request.logo || '⚽', request.user_id, now);
      await t.run('INSERT INTO team_members (team_id,user_id,role,joined_at) VALUES (?,?,?,?)', team.id, request.user_id, 'leader', now);
      return team.id;
    });
  }

  await run('UPDATE team_requests SET status = ?, note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?',
    status, note, ctx.user.id, new Date().toISOString(), request.id);
  return { request: requestOut(await get(`${REQUEST_SQL} WHERE r.id = ?`, request.id)), teamId };
}

async function cancelTeamRequest(ctx) {
  const request = await get('SELECT * FROM team_requests WHERE id = ? AND user_id = ?', idParam(ctx.params.id), ctx.user.id);
  if (!request) throw new ApiError(404, 'Team request not found.');
  if (request.status !== 'pending') throw new ApiError(400, 'Only pending requests can be cancelled.');
  await run('DELETE FROM team_requests WHERE id = ?', request.id);
  return { ok: true };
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
  route('POST', '/api/teams', createTeam, 'staff'),
  route('PATCH', '/api/teams/:id', updateTeam, 'user'),
  route('DELETE', '/api/teams/:id', deleteTeam, 'user'),
  route('POST', '/api/teams/:id/join', joinTeam, 'user'),
  route('POST', '/api/teams/:id/leave', leaveTeam, 'user'),
  route('PATCH', '/api/teams/:id/members/:userId', setMemberRole, 'user'),
  route('DELETE', '/api/teams/:id/members/:userId', removeMember, 'user'),
  route('POST', '/api/team-requests', createTeamRequest, 'user'),
  route('GET', '/api/team-requests', listTeamRequests, 'user'),
  route('PATCH', '/api/team-requests/:id', updateTeamRequest, 'staff'),
  route('DELETE', '/api/team-requests/:id', cancelTeamRequest, 'user')
];
