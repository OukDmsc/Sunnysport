import {
  state, api, h, frag, avatar, badge, statusBadge, pageHeader, emptyState, signInPrompt, toast,
  formModal, confirmDialog, navigate, playerCard, teamCard, fmtDate, isStaff, isAdmin, reloadView
} from './core.js';
import { t } from './i18n.js';

const TEAM_ROLE_TONE = { leader: 'amber', coach: 'blue', member: 'grey' };
const ROSTER_ROLES = [
  'Head Coach', 'Assistant Coach', 'Coach', 'Captain', 'Player', 'Goalkeeper',
  'Defender', 'Midfielder', 'Forward', 'Medical Staff', 'Manager', 'Team Manager'
];

const communityTabs = (active) => h('div', { class: 'segmented' },
  h('a', { class: active === 'players' ? 'active' : '', href: '#/players' }, '⚽ Players'),
  h('a', { class: active === 'teams' ? 'active' : '', href: '#/teams' }, '👥 Teams')
);

function searchBar(value, placeholder, action) {
  const form = h('form', {
    class: 'toolbar-search',
    onsubmit: (event) => {
      event.preventDefault();
      action(new FormData(form).get('q')?.trim() || '');
    }
  },
    h('input', { name: 'q', value, placeholder, 'aria-label': placeholder }),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Search')
  );
  return form;
}

/* -------------------------------- Players ----------------------------- */

export async function playersView(ctx) {
  const q = ctx.query.get('q') || '';
  const data = await api(`/api/players${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  return frag(
    pageHeader('Community', 'Meet the players at Sunny Sport Club.'),
    communityTabs('players'),
    h('div', { class: 'toolbar' },
      searchBar(q, 'Search players, clubs, positions…', (value) => navigate(`/players${value ? `?q=${encodeURIComponent(value)}` : ''}`)),
      h('div', { class: 'chips' },
        h('a', { class: `chip${!q ? ' active' : ''}`, href: '#/players' }, 'All'),
        ...data.clubs.slice(0, 8).map((club) => h('a', { class: 'chip', href: `#/players?q=${encodeURIComponent(club)}` }, club))
      )
    ),
    data.players.length
      ? h('div', { class: 'grid cards' }, ...data.players.map(playerCard))
      : h('div', { class: 'card' }, emptyState('⚽', 'No players found', 'Try another name or club.', h('a', { class: 'btn btn-ghost', href: '#/players' }, 'Clear search')))
  );
}

export async function playerView(ctx) {
  const data = await api(`/api/players/${ctx.params[0]}`);
  const player = data.player;
  return frag(
    h('nav', { class: 'breadcrumbs' }, h('a', { href: '#/players' }, 'Players'), h('span', { class: 'crumb-sep' }, '/'), h('span', {}, player.name)),
    h('section', { class: 'player-hero card' },
      h('div', { class: 'player-hero-media' }, player.photo || '⚽'),
      h('div', { class: 'player-hero-info' },
        h('div', { class: 'row wrap' },
          player.number !== null && player.number !== undefined ? h('span', { class: 'shirt-number big' }, `#${player.number}`) : null,
          player.position ? badge(player.position, 'blue') : null,
          player.club ? badge(player.club) : null,
          player.nationality ? badge(player.nationality, 'green') : null
        ),
        h('h1', {}, player.name),
        h('p', { class: 'muted' }, player.bio || 'Sunny Sport Club player profile.')
      )
    )
  );
}

/* --------------------------------- Teams ------------------------------ */

export async function teamsView(ctx) {
  const q = ctx.query.get('q') || '';
  const data = await api(`/api/teams${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const requests = state.me
    ? await api('/api/team-requests').then((d) => d.requests).catch(() => [])
    : [];

  const createTeam = () => {
    formModal({
      title: 'Create a team',
      submitLabel: 'Create team',
      note: 'You become the team leader. You can invite players to join and assign a coach.',
      fields: [
        { name: 'name', label: 'Team name', required: true, placeholder: 'Sunny Strikers' },
        { name: 'city', label: 'City', placeholder: 'Vientiane' },
        { name: 'logo', label: 'Logo (emoji or image URL)', placeholder: '⚡' },
        { name: 'description', label: 'About the team', type: 'textarea', placeholder: 'Who are you? When do you play?' }
      ],
      onSubmit: async (values) => {
        const result = await api('/api/teams', { method: 'POST', body: values });
        toast('Team created! You are the leader.', 'success');
        navigate(`/team/${result.team.id}`);
      }
    });
  };

  const requestTeam = () => {
    if (!state.me) { navigate('/login'); return; }
    formModal({
      title: 'Request a team',
      submitLabel: 'Send request',
      note: 'Owner, admin or staff review requests in Admin panel > Team requests. If approved, the team is created and you become its leader.',
      fields: [
        { name: 'name', label: 'Team name', required: true, placeholder: 'Sunny Strikers' },
        { name: 'city', label: 'City', placeholder: 'Vientiane' },
        { name: 'logo', label: 'Logo (emoji or image URL)', placeholder: '⚡' },
        { name: 'description', label: 'About the team', type: 'textarea', placeholder: 'Who are you? When do you play?' }
      ],
      onSubmit: async (values) => {
        await api('/api/team-requests', { method: 'POST', body: values });
        toast('Team request sent', 'success');
        reloadView();
      }
    });
  };

  const cancelRequest = async (request) => {
    const ok = await confirmDialog(`Cancel your request for ${request.name}?`, { confirmLabel: 'Cancel request', danger: true });
    if (!ok) return;
    try {
      await api(`/api/team-requests/${request.id}`, { method: 'DELETE' });
      toast('Request cancelled');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };

  const action = !state.me
    ? h('a', { class: 'btn btn-primary', href: '#/login' }, 'Sign in to join')
    : isStaff()
      ? h('div', { class: 'row wrap' },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: createTeam }, '+ Create team'),
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: requestTeam }, 'Request team'))
      : h('button', { class: 'btn btn-primary', type: 'button', onclick: requestTeam }, '+ Request team');

  return frag(
    pageHeader('Community', 'Find your squad, coach and leader.', action),
    communityTabs('teams'),
    h('div', { class: 'toolbar' },
      searchBar(q, 'Search teams or cities…', (value) => navigate(`/teams${value ? `?q=${encodeURIComponent(value)}` : ''}`))
    ),
    requests.length
      ? h('section', { class: 'section' },
          h('h2', {}, 'My team requests'),
          h('div', { class: 'stack' }, ...requests.map((request) => h('article', { class: 'card request-card' },
            h('div', { class: 'row between wrap' },
              h('div', {},
                h('h3', {}, `${request.logo || '⚽'} ${request.name}`),
                h('span', { class: 'muted small' }, [request.city, fmtDate(request.createdAt)].filter(Boolean).join(' · '))
              ),
              h('div', { class: 'row' },
                statusBadge(request.status),
                request.status === 'pending'
                  ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => cancelRequest(request) }, 'Cancel')
                  : null
              )
            ),
            request.note ? h('p', { class: 'muted small' }, request.note) : null
          ))))
      : null,
    data.myTeams?.length
      ? h('section', { class: 'section' },
          h('h2', {}, 'My teams'),
          h('div', { class: 'chips' }, ...data.myTeams.map((team) =>
            h('a', { class: 'chip active', href: `#/team/${team.id}` }, `${team.logo || '⚽'} ${team.name} · ${t(team.role)}`)
          ))
        )
      : null,
    data.teams.length
      ? h('div', { class: 'grid cards' }, ...data.teams.map(teamCard))
      : h('div', { class: 'card' }, emptyState('👥', 'No teams yet', 'Be the first to start a team.', state.me ? h('button', { class: 'btn btn-primary', type: 'button', onclick: isStaff() ? createTeam : requestTeam }, isStaff() ? 'Create team' : 'Request team') : h('a', { class: 'btn btn-primary', href: '#/login' }, 'Sign in')))
  );
}

export async function teamView(ctx) {
  const teamData = await api(`/api/teams/${ctx.params[0]}`);
  const { team, members, myRole } = teamData;
  const canManageRoster = isStaff() || ['leader', 'coach'].includes(myRole);
  const roster = canManageRoster
    ? (await api(`/api/teams/${team.id}/roster`)).roster
    : teamData.roster || [];
  const meId = state.me?.id;

  const act = async (fn, okMessage) => {
    try {
      await fn();
      if (okMessage) toast(okMessage, 'success');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };

  const join = () => act(() => api(`/api/teams/${team.id}/join`, { method: 'POST' }), 'You joined the team!');
  const leave = async () => {
    const ok = await confirmDialog('Leave this team?', { confirmLabel: 'Leave team', danger: true });
    if (ok) act(() => api(`/api/teams/${team.id}/leave`, { method: 'POST' }), 'You left the team.');
  };
  const remove = async (member) => {
    const ok = await confirmDialog(`Remove ${member.displayName} from the team?`, { confirmLabel: 'Remove', danger: true });
    if (ok) act(() => api(`/api/teams/${team.id}/members/${member.userId}`, { method: 'DELETE' }), 'Member removed.');
  };
  const setRole = async (member, role) => {
    if (role === 'leader' && !(await confirmDialog(`Make ${member.displayName} the team leader? You will become a regular member.`, { confirmLabel: 'Transfer leadership' }))) {
      reloadView();
      return;
    }
    act(() => api(`/api/teams/${team.id}/members/${member.userId}`, { method: 'PATCH', body: { role } }), 'Role updated.');
  };
  const editRosterProfile = (member = null) => formModal({
    title: t(member ? 'Edit roster profile' : 'Add roster profile'),
    submitLabel: t(member ? 'Save profile' : 'Add profile'),
    fields: [
      { name: 'name', label: t('Name'), required: true, value: member?.name },
      { name: 'role', label: t('Role'), type: 'select', value: member?.role || 'Player', options: ROSTER_ROLES },
      { name: 'number', label: t('Shirt number'), type: 'number', min: 0, max: 99, value: member?.number ?? '' },
      { name: 'contact', label: t('Contact'), value: member?.contact },
      { name: 'photo', label: t('Photo (emoji or URL)'), value: member?.photo }
    ],
    onSubmit: async (values) => {
      if (member) {
        await api(`/api/teams/${team.id}/roster/${member.id}`, { method: 'PATCH', body: values });
        toast(t('Roster profile updated'), 'success');
      } else {
        await api(`/api/teams/${team.id}/roster`, { method: 'POST', body: values });
        toast(t('Roster profile added'), 'success');
      }
      reloadView();
    }
  });
  const removeRosterProfile = async (member) => {
    const ok = await confirmDialog(t('Remove {name} from the team roster?', { name: member.name }), { confirmLabel: t('Remove'), danger: true });
    if (ok) act(() => api(`/api/teams/${team.id}/roster/${member.id}`, { method: 'DELETE' }), t('Roster profile removed.'));
  };
  const editTeam = () => formModal({
    title: 'Edit team',
    fields: [
      { name: 'name', label: 'Team name', required: true, value: team.name },
      { name: 'city', label: 'City', value: team.city },
      { name: 'logo', label: 'Logo (emoji or image URL)', value: team.logo },
      { name: 'description', label: 'About the team', type: 'textarea', value: team.description }
    ],
    onSubmit: async (values) => {
      await api(`/api/teams/${team.id}`, { method: 'PATCH', body: values });
      toast('Team updated', 'success');
      reloadView();
    }
  });
  const deleteTeam = async () => {
    const ok = await confirmDialog(`Delete ${team.name}? This cannot be undone.`, { confirmLabel: 'Delete team', danger: true });
    if (!ok) return;
    try {
      await api(`/api/teams/${team.id}`, { method: 'DELETE' });
      toast('Team deleted');
      navigate('/teams');
    } catch (err) { toast(err.message, 'error'); }
  };

  return frag(
    h('nav', { class: 'breadcrumbs' }, h('a', { href: '#/teams' }, 'Teams'), h('span', { class: 'crumb-sep' }, '/'), h('span', {}, team.name)),
    h('section', { class: 'team-hero card' },
      h('div', { class: 'team-hero-logo' }, team.logo || '⚽'),
      h('div', { class: 'team-hero-info' },
        h('h1', {}, team.name),
        h('p', { class: 'muted' }, [team.city, t('{count} members', { count: team.memberCount })].filter(Boolean).join(' · ')),
        h('p', {}, team.description || 'A team at Sunny Sport Club.'),
        h('div', { class: 'row wrap' },
          team.leaderName ? badge(`👑 ${t('Leader: {name}', { name: team.leaderName })}`, 'amber') : null,
          team.coachName ? badge(`📋 ${t('Coach: {name}', { name: team.coachName })}`, 'blue') : null,
          myRole ? badge(t('You: {role}', { role: t(myRole) }), 'green') : null
        ),
        h('div', { class: 'row wrap team-actions' },
          !state.me ? h('a', { class: 'btn btn-primary', href: '#/login' }, 'Sign in to join') : null,
          state.me && !myRole ? h('button', { class: 'btn btn-primary', type: 'button', onclick: join }, 'Join team') : null,
          myRole ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: leave }, 'Leave team') : null,
          (myRole === 'leader' || isAdmin()) ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: editTeam }, 'Edit team') : null,
          (myRole === 'leader' || isAdmin()) ? h('button', { class: 'btn btn-danger', type: 'button', onclick: deleteTeam }, 'Delete team') : null
        )
      )
    ),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' },
        h('div', {}, h('h2', {}, t('Team roster')), h('p', { class: 'muted' }, t('{count} roster profiles', { count: roster.length }))),
        canManageRoster ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => editRosterProfile() }, t('+ Add profile')) : null
      ),
      roster.length
        ? h('div', { class: 'stack' }, ...roster.map((member) => h('article', { class: 'card member-row roster-row' },
            avatar(member.photo, member.name, 'md'),
            h('div', { class: 'member-info' },
              h('div', { class: 'row wrap' },
                h('strong', {}, member.name),
                badge(member.role, TEAM_ROLE_TONE[member.role.toLowerCase()] || 'blue'),
                member.number !== null && member.number !== undefined ? h('span', { class: 'shirt-number' }, `#${member.number}`) : null
              ),
              canManageRoster && member.contact ? h('span', { class: 'muted small' }, member.contact) : null
            ),
            canManageRoster ? h('div', { class: 'member-actions' },
              h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => editRosterProfile(member) }, t('Edit')),
              h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': `Remove ${member.name} from roster`, onclick: () => removeRosterProfile(member) }, '✕')
            ) : null
          )))
        : h('div', { class: 'card' }, emptyState('⚽', t('No roster profiles'), t('Add coaches and players to this team roster.'), canManageRoster ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => editRosterProfile() }, t('Add profile')) : null)),
    ),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' },
        h('div', {}, h('h2', {}, t('Team accounts')), h('p', { class: 'muted' }, t('Signed-in members who joined the team through Sunny Sport Club.')))
      ),
      h('div', { class: 'stack' }, ...members.map((member) => h('article', { class: 'card member-row' },
        avatar(member.avatar, member.displayName, 'md'),
        h('div', { class: 'member-info' },
          h('div', { class: 'row wrap' },
            h('strong', {}, member.displayName),
            badge(member.role, TEAM_ROLE_TONE[member.role]),
            member.userId === meId ? badge('you', 'green') : null
          ),
          h('span', { class: 'muted small' }, `@${member.username} · ${t('joined {date}', { date: fmtDate(member.joinedAt) })}`)
        ),
        myRole === 'leader' && member.userId !== meId
          ? h('div', { class: 'member-actions' },
              h('select', {
                'aria-label': `Role for ${member.displayName}`,
                value: member.role,
                onchange: (event) => setRole(member, event.target.value)
              },
                h('option', { value: 'member', selected: member.role === 'member' }, 'Member'),
                h('option', { value: 'coach', selected: member.role === 'coach' }, 'Coach'),
                h('option', { value: 'leader', selected: member.role === 'leader' }, 'Leader')
              ),
              h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': `Remove ${member.displayName}`, onclick: () => remove(member) }, '✕')
            )
          : null
      )))
    )
  );
}
