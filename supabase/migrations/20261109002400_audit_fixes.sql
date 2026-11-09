-- Audit du 09/11/2026
-- 1. Site de réservation directe : une demande « en attente » bloque la chambre ; sans limite,
--    un robot pourrait rendre tout le riad indisponible. Limites anti-abus.
create or replace function public.site_book(p_slug text, p_room uuid, p_check_in date, p_check_out date, p_guests integer,
                                            p_name text, p_email text, p_phone text, p_language public.lang, p_notes text)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_property uuid;
  v_total numeric;
  v_id uuid;
begin
  select w.property_id into v_property from websites w where w.slug = p_slug and w.published;
  if v_property is null then raise exception 'site not found'; end if;

  if length(coalesce(trim(p_name), '')) < 2 or length(p_name) > 120 then raise exception 'invalid name'; end if;
  if coalesce(p_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(p_email) > 200 then raise exception 'invalid email'; end if;
  if length(coalesce(p_phone, '')) > 40 or length(coalesce(p_notes, '')) > 1000 then raise exception 'invalid input'; end if;
  if p_check_out - p_check_in > 30 then raise exception 'stay too long'; end if;
  if p_check_in > current_date + 550 then raise exception 'too far ahead'; end if;

  -- au plus 3 demandes en attente par e-mail, et 15 nouvelles demandes par heure et par riad
  if (select count(*) from reservations where property_id = v_property and source = 'direct' and status = 'pending'
        and lower(guest_email) = lower(p_email)) >= 3 then
    raise exception 'too many pending requests' using hint = 'rate_limited';
  end if;
  if (select count(*) from reservations where property_id = v_property and source = 'direct' and status = 'pending'
        and created_at > now() - interval '1 hour') >= 15 then
    raise exception 'too many requests' using hint = 'rate_limited';
  end if;

  select q.total_mad into v_total
  from public.site_quote(p_slug, p_check_in, p_check_out, p_guests) q
  where q.room_id = p_room;
  if v_total is null then raise exception 'room not available'; end if;

  insert into reservations (property_id, room_id, source, status, guest_name, guest_email, guest_phone, guests, language,
                            check_in, check_out, amount_mad, notes)
  values (v_property, p_room, 'direct', 'pending', trim(p_name), p_email, nullif(p_phone, ''), greatest(p_guests, 1),
          coalesce(p_language, 'fr'), p_check_in, p_check_out, v_total, nullif(p_notes, ''))
  returning id into v_id;
  return v_id;
end $$;

-- 2. Performances : index des clés étrangères signalées par Supabase
create index if not exists cash_movements_created_by_idx on public.cash_movements (created_by);
create index if not exists cash_movements_reservation_idx on public.cash_movements (reservation_id);
create index if not exists hk_photos_property_idx on public.hk_photos (property_id);
create index if not exists ical_feeds_room_idx on public.ical_feeds (room_id);
create index if not exists invoices_reservation_idx on public.invoices (reservation_id);
create index if not exists notifications_property_idx on public.notifications (property_id);
create index if not exists property_members_user_idx on public.property_members (user_id);
create index if not exists reservation_extras_property_idx on public.reservation_extras (property_id);
create index if not exists room_cleaning_updated_by_idx on public.room_cleaning (updated_by);
create index if not exists rooms_property_idx on public.rooms (property_id);
create index if not exists staff_property_idx on public.staff (property_id);
create index if not exists staff_leaves_staff_idx on public.staff_leaves (staff_id);
create index if not exists statement_lines_cash_idx on public.statement_lines (matched_cash_id);
create index if not exists statement_lines_reservation_idx on public.statement_lines (matched_reservation_id);
create index if not exists subscriptions_activated_by_idx on public.subscriptions (activated_by);
create index if not exists support_messages_author_idx on public.support_messages (author_id);
create index if not exists support_requests_property_idx on public.support_requests (property_id);
create index if not exists support_requests_user_idx on public.support_requests (user_id);
create index if not exists zoho_connections_connected_by_idx on public.zoho_connections (connected_by);
create index if not exists zoho_oauth_states_property_idx on public.zoho_oauth_states (property_id);
create index if not exists zoho_oauth_states_user_idx on public.zoho_oauth_states (user_id);

-- 3. Règles d'accès : auth.uid() évalué une seule fois par requête (et non par ligne)
alter policy "users create support requests" on public.support_requests
  with check (user_id = (select auth.uid()) and (property_id is null or private.is_member(property_id)));
alter policy "users read own support requests" on public.support_requests
  using (user_id = (select auth.uid()) or private.is_platform_admin());
alter policy "users read own notifications" on public.notifications using (user_id = (select auth.uid()));
alter policy "users mark own notifications" on public.notifications
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy "users delete own notifications" on public.notifications using (user_id = (select auth.uid()));
alter policy "users manage own prefs" on public.notification_prefs
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy "users manage own push subscriptions" on public.push_subscriptions
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy "read thread" on public.support_messages using (
  private.is_platform_admin()
  or exists (select 1 from support_requests r where r.id = request_id and r.user_id = (select auth.uid()))
);
alter policy "customer replies" on public.support_messages with check (
  not is_admin and author_id = (select auth.uid())
  and exists (select 1 from support_requests r where r.id = request_id and r.user_id = (select auth.uid()))
);
alter policy "admin replies" on public.support_messages with check (
  is_admin and author_id = (select auth.uid()) and private.is_platform_admin()
);
