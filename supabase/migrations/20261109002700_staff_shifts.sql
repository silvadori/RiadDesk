-- Planning de l'équipe : équipe, shift habituel (jour / nuit / horaires normaux) et changements ponctuels
create type public.shift_kind as enum ('day', 'night', 'normal');

alter table public.staff
  add column team text not null default 'other' check (team in ('reception', 'housekeeping', 'kitchen', 'maintenance', 'other')),
  add column shift public.shift_kind not null default 'normal',
  add column shift_start time not null default '09:00',
  add column shift_end time not null default '17:00';

-- Exceptions sur un jour : échange de shift, repos supplémentaire, horaires différents
create table public.staff_shift_overrides (
  staff_id uuid not null references public.staff(id) on delete cascade,
  date date not null,
  off boolean not null default false,          -- true = repos ce jour-là
  shift public.shift_kind,
  shift_start time,
  shift_end time,
  note text check (note is null or length(note) <= 200),
  updated_at timestamptz not null default now(),
  primary key (staff_id, date),
  check (off or (shift is not null and shift_start is not null and shift_end is not null))
);
alter table public.staff_shift_overrides enable row level security;
create policy "owners all shift overrides" on public.staff_shift_overrides
  for all using (exists (select 1 from public.staff s where s.id = staff_id and private.is_owner(s.property_id)))
  with check (exists (select 1 from public.staff s where s.id = staff_id and private.is_owner(s.property_id)));
