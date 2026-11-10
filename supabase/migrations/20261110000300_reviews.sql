-- Avis clients : note du voyageur après son séjour (lien personnel), redirection vers les plateformes
-- publiques si la note est bonne, traitement interne sinon.

-- Réglages : liens vers les pages d'avis publiques et seuil de redirection
create table public.review_settings (
  property_id uuid primary key references public.properties(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  google_url text check (google_url is null or google_url ~ '^https://'),
  booking_url text check (booking_url is null or booking_url ~ '^https://'),
  tripadvisor_url text check (tripadvisor_url is null or tripadvisor_url ~ '^https://'),
  airbnb_url text check (airbnb_url is null or airbnb_url ~ '^https://'),
  threshold int not null default 4 check (threshold between 2 and 5),
  updated_at timestamptz not null default now()
);
alter table public.review_settings enable row level security;
create policy "members read review settings" on public.review_settings for select using (private.is_member(property_id));
create policy "owners write review settings" on public.review_settings for all using (private.is_owner(property_id)) with check (private.is_owner(property_id));

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  reservation_id uuid unique references public.reservations(id) on delete set null,
  guest_name text not null,
  rating int not null check (rating between 1 and 5),
  details jsonb not null default '{}',      -- notes détaillées : cleanliness, welcome, breakfast, location (1 à 5)
  comment text check (comment is null or length(comment) <= 2000),
  public_platform text,                     -- plateforme publique ouverte par le voyageur (google, booking…)
  status text not null default 'new' check (status in ('new', 'handled')),
  handled_note text check (handled_note is null or length(handled_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reviews_property on public.reviews (property_id, created_at desc);
alter table public.reviews enable row level security;
create policy "members read reviews" on public.reviews for select using (private.is_member(property_id));
create policy "members handle reviews" on public.reviews for update using (private.is_member(property_id)) with check (private.is_member(property_id));
create policy "owners delete reviews" on public.reviews for delete using (private.is_owner(property_id));

-- Page publique : infos du riad, prénom du voyageur, liens publics, avis déjà donné
create or replace function public.review_public(p_token text, p_reservation uuid)
returns json language sql stable security definer set search_path = public
as $$
  select json_build_object(
    'property', p.name, 'city', p.city, 'whatsapp', p.whatsapp_phone, 'threshold', rs.threshold,
    'guest', split_part(r.guest_name, ' ', 1), 'source', r.source,
    'links', json_build_object('google', rs.google_url, 'booking', rs.booking_url, 'tripadvisor', rs.tripadvisor_url, 'airbnb', rs.airbnb_url),
    'review', (select json_build_object('rating', v.rating, 'comment', v.comment, 'details', v.details) from reviews v where v.reservation_id = r.id))
  from review_settings rs
  join properties p on p.id = rs.property_id
  join reservations r on r.id = p_reservation and r.property_id = rs.property_id and r.status <> 'cancelled'
  where rs.token = p_token and length(p_token) >= 16
$$;
revoke execute on function public.review_public(text, uuid) from public;
grant execute on function public.review_public(text, uuid) to anon, authenticated;

-- Envoi (ou correction dans les 7 jours) de l'avis
create or replace function public.review_submit(p_token text, p_reservation uuid, p_rating int, p_comment text, p_details jsonb)
returns json language plpgsql security definer set search_path = public
as $$
declare rs review_settings; r reservations; v_details jsonb := '{}'; k text; n int;
begin
  select * into rs from review_settings where token = p_token and length(p_token) >= 16;
  if rs.property_id is null then raise exception 'not found'; end if;
  select * into r from reservations where id = p_reservation and property_id = rs.property_id and status <> 'cancelled';
  if r.id is null then raise exception 'not found'; end if;
  if r.check_in > current_date then raise exception 'stay not started'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'invalid rating'; end if;
  -- anti-abus : 30 avis par heure et par riad
  if (select count(*) from reviews where property_id = rs.property_id and updated_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many requests' using hint = 'rate_limited';
  end if;
  -- notes détaillées : seulement les rubriques connues, de 1 à 5
  foreach k in array array['cleanliness', 'welcome', 'breakfast', 'location'] loop
    n := case when jsonb_typeof(p_details->k) = 'number' then (p_details->>k)::int end;
    if n between 1 and 5 then v_details := v_details || jsonb_build_object(k, n); end if;
  end loop;

  insert into reviews (property_id, reservation_id, guest_name, rating, details, comment)
  values (rs.property_id, r.id, coalesce(nullif(trim(r.guest_name), ''), 'Voyageur'), p_rating, v_details,
          nullif(left(trim(coalesce(p_comment, '')), 2000), ''))
  on conflict (reservation_id) do update
    set rating = excluded.rating, details = excluded.details, comment = excluded.comment, updated_at = now(),
        status = case when excluded.rating < rs.threshold then 'new' else reviews.status end
    where reviews.created_at > now() - interval '7 days';
  if not found then raise exception 'review locked'; end if;
  return json_build_object('positive', p_rating >= rs.threshold);
end $$;
revoke execute on function public.review_submit(text, uuid, int, text, jsonb) from public;
grant execute on function public.review_submit(text, uuid, int, text, jsonb) to anon, authenticated;

-- Le voyageur a ouvert une plateforme publique (suivi du taux de conversion)
create or replace function public.review_clicked(p_token text, p_reservation uuid, p_platform text)
returns void language sql security definer set search_path = public
as $$
  update reviews v set public_platform = p_platform
  from review_settings rs
  where rs.token = p_token and length(p_token) >= 16 and v.property_id = rs.property_id and v.reservation_id = p_reservation
    and p_platform in ('google', 'booking', 'tripadvisor', 'airbnb')
$$;
revoke execute on function public.review_clicked(text, uuid, text) from public;
grant execute on function public.review_clicked(text, uuid, text) to anon, authenticated;

-- Notification de l'équipe : avis reçu (à traiter si la note est sous le seuil)
create or replace function private.notify_review()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_threshold int;
begin
  if tg_op = 'UPDATE' and new.rating = old.rating and new.comment is not distinct from old.comment then return new; end if;
  select threshold into v_threshold from review_settings where property_id = new.property_id;
  perform private.notify_property(new.property_id,
    case when new.rating < coalesce(v_threshold, 4) then 'review_low' else 'review' end,
    jsonb_build_object('guest', new.guest_name, 'rating', new.rating, 'comment', left(coalesce(new.comment, ''), 140)),
    '/reviews');
  return new;
end $$;
create trigger reviews_notify after insert or update of rating, comment on public.reviews
  for each row execute function private.notify_review();

-- Message « Demande d'avis » : ajoute le lien {avis} aux modèles encore d'origine
update message_templates set body = body || E'\n{avis}'
where kind = 'review' and body not like '%{avis}%'
  and body in ('Merci {guest_name} pour votre séjour au {property_name} ! Un avis de votre part nous aiderait beaucoup.',
               'Thank you {guest_name} for staying at {property_name}! A review would help us a lot.',
               'شكرا {guest_name} على إقامتكم في {property_name}! رأيكم يساعدنا كثيرا.');
