update public.pitches
set active = 0
where name in ('Sunny Arena', 'Sunny Court 7', 'Sunny Futsal');

insert into public.pitches (name, kind, surface, price_per_hour_cents, open_hour, close_hour, image)
select 'Sunny Stadium 9v9', '9v9', 'Natural grass', 1000, 8, 21, '🏟️'
where not exists (
  select 1 from public.pitches where name = 'Sunny Stadium 9v9'
);