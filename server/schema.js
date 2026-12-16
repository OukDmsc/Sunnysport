export const SCHEMA_SQL = `
create extension if not exists citext;

create table if not exists users (
  id bigserial primary key,
  username citext not null unique,
  email citext unique,
  password_hash text not null,
  role text not null default 'user' check (role in ('user','staff','admin','owner','dev')),
  membership_tier text not null default 'none' check (membership_tier in ('none','bronze','silver','gold','diamond')),
  status text not null default 'active' check (status in ('active','blocked')),
  display_name text not null,
  avatar text not null default '',
  bio text not null default '',
  favorite_club text not null default '',
  facebook text not null default '',
  tiktok text not null default '',
  telegram text not null default '',
  phone text unique,
  phone_verified_at text,
  created_at text not null
);
alter table users alter column email drop not null;
alter table users add column if not exists phone text;
alter table users add column if not exists phone_verified_at text;
alter table users add column if not exists membership_tier text not null default 'none';
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check check (role in ('user','staff','admin','owner','dev'));
do $membership$
declare
  membership_default text;
begin
  select column_default into membership_default
  from information_schema.columns
  where table_schema = 'public' and table_name = 'users' and column_name = 'membership_tier';

  if membership_default like '%bronze%' then
    alter table public.users drop constraint if exists users_membership_tier_check;
    update public.users set membership_tier = 'none' where membership_tier = 'bronze';
  end if;

  alter table public.users alter column membership_tier set default 'none';

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.users'::regclass and conname = 'users_membership_tier_check'
  ) then
    alter table public.users add constraint users_membership_tier_check
      check (membership_tier in ('none','bronze','silver','gold','diamond'));
  end if;
end;
$membership$;

create table if not exists sessions (
  token_hash text primary key,
  user_id bigint not null references users(id) on delete cascade,
  expires_at text not null,
  created_at text not null
);

create table if not exists password_resets (
  token_hash text primary key,
  user_id bigint not null references users(id) on delete cascade,
  expires_at text not null,
  used_at text
);

create table if not exists otp_codes (
  id bigserial primary key,
  phone text not null,
  purpose text not null check (purpose in ('login','recovery','verify')),
  code_hash text not null,
  user_id bigint references users(id) on delete cascade,
  attempts integer not null default 0,
  expires_at text not null,
  used_at text,
  created_at text not null
);

create table if not exists products (
  id bigserial primary key,
  name text not null,
  description text not null default '',
  price_cents integer not null check (price_cents >= 0),
  category text not null default 'Gear',
  image text not null default '',
  stock integer not null default 0,
  active integer not null default 1,
  created_at text not null
);

create table if not exists cart_items (
  user_id bigint not null references users(id) on delete cascade,
  product_id bigint not null references products(id) on delete cascade,
  qty integer not null check (qty > 0),
  primary key (user_id, product_id)
);

create table if not exists orders (
  id bigserial primary key,
  user_id bigint not null references users(id),
  status text not null default 'pending' check (status in ('pending','paid','shipped','completed','cancelled')),
  total_cents integer not null,
  subtotal_cents integer not null default 0,
  discount_cents integer not null default 0,
  discount_percent integer not null default 0,
  contact_name text not null default '',
  contact_phone text not null default '',
  address text not null default '',
  note text not null default '',
  created_at text not null
);
alter table orders add column if not exists subtotal_cents integer not null default 0;
alter table orders add column if not exists discount_cents integer not null default 0;
alter table orders add column if not exists discount_percent integer not null default 0;

create table if not exists order_items (
  id bigserial primary key,
  order_id bigint not null references orders(id) on delete cascade,
  product_id bigint,
  name text not null,
  unit_price_cents integer not null,
  qty integer not null
);

create table if not exists pitches (
  id bigserial primary key,
  name text not null,
  kind text not null default 'Football',
  surface text not null default 'Grass',
  price_per_hour_cents integer not null check (price_per_hour_cents >= 0),
  open_hour integer not null default 6,
  close_hour integer not null default 23,
  image text not null default '',
  active integer not null default 1
);

create table if not exists bookings (
  id bigserial primary key,
  pitch_id bigint not null references pitches(id),
  user_id bigint not null references users(id),
  date text not null,
  start_hour integer not null,
  hours integer not null default 1,
  total_cents integer not null,
  subtotal_cents integer not null default 0,
  discount_cents integer not null default 0,
  discount_percent integer not null default 0,
  status text not null default 'pending' check (status in ('pending','confirmed','cancelled','completed')),
  note text not null default '',
  created_at text not null
);
alter table bookings add column if not exists subtotal_cents integer not null default 0;
alter table bookings add column if not exists discount_cents integer not null default 0;
alter table bookings add column if not exists discount_percent integer not null default 0;

create table if not exists players (
  id bigserial primary key,
  name text not null,
  club text not null default '',
  position text not null default '',
  nationality text not null default '',
  number integer,
  photo text not null default '',
  bio text not null default '',
  created_at text not null
);

create table if not exists teams (
  id bigserial primary key,
  name citext not null unique,
  description text not null default '',
  city text not null default '',
  logo text not null default '',
  created_by bigint not null references users(id),
  created_at text not null
);

create table if not exists team_members (
  team_id bigint not null references teams(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  role text not null default 'member' check (role in ('member','coach','leader')),
  joined_at text not null,
  primary key (team_id, user_id)
);

create table if not exists team_roster_members (
  id bigserial primary key,
  team_id bigint not null references teams(id) on delete cascade,
  name text not null,
  role text not null default 'Player',
  number integer,
  contact text not null default '',
  photo text not null default '',
  created_at text not null
);

create table if not exists team_requests (
  id bigserial primary key,
  user_id bigint not null references users(id) on delete cascade,
  name citext not null,
  description text not null default '',
  city text not null default '',
  logo text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  note text not null default '',
  reviewed_by bigint references users(id),
  created_at text not null,
  reviewed_at text
);

create index if not exists idx_bookings_pitch_date on bookings(pitch_id, date);
create index if not exists idx_team_members_user on team_members(user_id);
create index if not exists idx_team_roster_team on team_roster_members(team_id);
create index if not exists idx_sessions_user on sessions(user_id);
create index if not exists idx_otp_phone_purpose on otp_codes(phone, purpose);
create index if not exists idx_team_requests_status on team_requests(status);
`;
