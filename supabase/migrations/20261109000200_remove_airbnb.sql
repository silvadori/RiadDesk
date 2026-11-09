-- Retire Airbnb des sources de réservation
alter type public.booking_source rename to booking_source_old;
create type public.booking_source as enum ('direct', 'booking', 'expedia', 'other');

alter table public.reservations alter column source drop default;
alter table public.reservations
  alter column source type public.booking_source using source::text::public.booking_source;
alter table public.reservations alter column source set default 'direct';

alter table public.ical_feeds
  alter column source type public.booking_source using source::text::public.booking_source;

drop type public.booking_source_old;
