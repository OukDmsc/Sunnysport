alter table public.users alter column email drop not null;

alter table public.users drop constraint if exists users_role_check;
alter table public.users add constraint users_role_check
  check (role in ('user','staff','admin','owner','dev'));
