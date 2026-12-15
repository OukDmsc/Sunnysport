import {
  state, api, h, frag, avatar, badge, statusBadge, pageHeader, emptyState, signInPrompt, toast,
  formModal, confirmDialog, navigate, playerCard, teamCard, fmtDate, timeAgo, isStaff, reloadView
} from './core.js';
import { t } from './i18n.js';

const REACTION_META = {
  like: { emoji: '👍', label: 'Like' },
  love: { emoji: '❤️', label: 'Love' },
  fire: { emoji: '🔥', label: 'Fire' },
  wow: { emoji: '😮', label: 'Wow' },
  sad: { emoji: '😢', label: 'Sad' }
};

const TEAM_ROLE_TONE = { leader: 'amber', coach: 'blue', member: 'grey' };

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
    pageHeader('Community', 'Follow players, react and join the conversation.'),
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

  const reactionBar = h('div', { class: 'reaction-bar' });
  const renderReactions = () => {
    reactionBar.replaceChildren(...Object.entries(REACTION_META).map(([type, meta]) => h('button', {
      type: 'button',
      class: `reaction${player.myReaction === type ? ' active' : ''}`,
      title: state.me ? `React with ${meta.label}` : 'Sign in to react',
      onclick: () => react(type)
    },
      h('span', { class: 'reaction-emoji', 'aria-hidden': 'true' }, meta.emoji),
      h('span', {}, player.reactions[type] || 0)
    )));
  };
  const react = async (type) => {
    if (!state.me) { toast(t('Please sign in to react to players.'), 'info'); navigate('/login'); return; }
    try {
      const r = await api(`/api/players/${player.id}/reactions`, { method: 'POST', body: { type } });
      player.reactions = r.reactions;
      player.myReaction = r.myReaction;
      player.total = r.total;
      renderReactions();
    } catch (err) { toast(err.message, 'error'); }
  };
  renderReactions();

  const commentForm = state.me
    ? h('form', { class: 'comment-form card' },
        h('div', { class: 'row comment-as' }, avatar(state.me.avatar, state.me.displayName, 'sm'), h('span', {}, t('Comment as {name}', { name: state.me.displayName }))),
        h('textarea', { name: 'body', rows: 3, maxlength: 500, required: true, placeholder: 'Share your thoughts about this player…' }),
        h('button', { class: 'btn btn-primary', type: 'submit' }, 'Post comment')
      )
    : h('div', { class: 'card comment-form' },
        h('p', { class: 'muted' }, 'Sign in to react and comment.'),
        h('div', { class: 'row' },
          h('a', { class: 'btn btn-primary btn-sm', href: '#/login' }, 'Sign in'),
          h('a', { class: 'btn btn-ghost btn-sm', href: '#/register' }, 'Create account')
        )
      );

  if (commentForm.tagName === 'FORM') {
    commentForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const body = new FormData(commentForm).get('body');
      try {
        await api(`/api/players/${player.id}/comments`, { method: 'POST', body: { body } });
        toast('Comment posted', 'success');
        reloadView();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  const deleteComment = async (comment) => {
    const ok = await confirmDialog('Delete this comment?', { confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try {
      await api(`/api/comments/${comment.id}`, { method: 'DELETE' });
      toast('Comment deleted');
      reloadView();
    } catch (err) { toast(err.message, 'error'); }
  };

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
        h('p', { class: 'muted' }, player.bio || 'Sunny Sport Club player profile.'),
        h('div', { class: 'reaction-wrap' }, h('span', { class: 'muted small' }, t('{count} reactions', { count: player.total || 0 })), reactionBar)
      )
    ),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('div', {}, h('h2', {}, 'Comments'), h('p', { class: 'muted' }, t('{count} comments from the community.', { count: data.comments.length })))),
      commentForm,
      data.comments.length
        ? h('div', { class: 'stack comments' }, ...data.comments.map((comment) => h('article', { class: 'comment card' },
            h('div', { class: 'row between' },
              h('div', { class: 'row comment-author' },
                avatar(comment.user.avatar, comment.user.displayName, 'sm'),
                h('div', {},
                  h('strong', {}, comment.user.displayName),
                  h('span', { class: 'muted small block' }, timeAgo(comment.createdAt))
                )
              ),
              (state.me && (state.me.id === comment.user.id || isStaff()))
                ? h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': 'Delete comment', onclick: () => deleteComment(comment) }, '✕')
                : null
            ),
            h('p', { class: 'comment-body' }, comment.body)
          )))
        : h('div', { class: 'card' }, emptyState('💬', 'No comments yet', 'Be the first to say something.'))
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
      note: 'Owner, admin or staff will review your request. If approved, the team is created and you become its leader.',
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
  const { team, members, myRole } = await api(`/api/teams/${ctx.params[0]}`);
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
          myRole === 'leader' ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: editTeam }, 'Edit team') : null,
          myRole === 'leader' ? h('button', { class: 'btn btn-danger', type: 'button', onclick: deleteTeam }, 'Delete team') : null
        )
      )
    ),
    h('section', { class: 'section' },
      h('div', { class: 'section-head' },
        h('div', {}, h('h2', {}, 'Squad'), h('p', { class: 'muted' }, 'Leader manages the team. Coach trains it. Members play.'))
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
