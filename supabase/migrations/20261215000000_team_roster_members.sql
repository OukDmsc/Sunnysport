create table if not exists public.team_roster_members (
  id bigserial primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  name text not null,
  role text not null default 'Player',
  number integer,
  contact text not null default '',
  photo text not null default '',
  created_at text not null
);

create index if not exists idx_team_roster_team
  on public.team_roster_members(team_id);