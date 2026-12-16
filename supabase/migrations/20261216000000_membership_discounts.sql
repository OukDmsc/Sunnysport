alter table public.users
  add column if not exists membership_tier text not null default 'none';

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
  alter table public.users drop constraint if exists users_membership_tier_check;
  alter table public.users add constraint users_membership_tier_check
    check (membership_tier in ('none','bronze','silver','gold','diamond'));
end;
$membership$;

alter table public.orders
  add column if not exists subtotal_cents integer not null default 0,
  add column if not exists discount_cents integer not null default 0,
  add column if not exists discount_percent integer not null default 0;

alter table public.bookings
  add column if not exists subtotal_cents integer not null default 0,
  add column if not exists discount_cents integer not null default 0,
  add column if not exists discount_percent integer not null default 0;