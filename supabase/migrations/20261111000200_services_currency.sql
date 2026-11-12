-- Extras & services : catalogue affiché en dirhams ou en euros.
-- Les prix des services sont saisis dans la devise du catalogue ; la comptabilité reste en MAD
-- (conversion avec le taux du riad au moment où la demande est confirmée).

alter table public.properties
  add column services_currency text not null default 'MAD' check (services_currency in ('MAD', 'EUR')),
  add column eur_rate numeric(6,3) not null default 10.8 check (eur_rate between 5 and 20);

alter table public.service_requests
  add column currency text not null default 'MAD' check (currency in ('MAD', 'EUR'));

-- Changer la devise du catalogue (module « services ») ; option : convertir les prix existants
create or replace function public.services_set_currency(p_property uuid, p_currency text, p_rate numeric, p_convert boolean default true)
returns void language plpgsql security definer set search_path = public
as $$
declare v_old text;
begin
  if not private.can(p_property, 'services') then raise exception 'forbidden'; end if;
  if p_currency not in ('MAD', 'EUR') then raise exception 'bad currency'; end if;
  if p_rate is null or p_rate < 5 or p_rate > 20 then raise exception 'bad rate'; end if;
  select services_currency into v_old from properties where id = p_property for update;
  update properties set services_currency = p_currency, eur_rate = p_rate where id = p_property;
  if p_convert and v_old is distinct from p_currency then
    update services set price_mad = case
        when p_currency = 'EUR' then round(price_mad / p_rate)          -- MAD -> € (arrondi à l'euro)
        else round(price_mad * p_rate / 10) * 10                         -- € -> MAD (arrondi à 10 MAD)
      end
    where property_id = p_property;
  end if;
end $$;
revoke execute on function public.services_set_currency(uuid, text, numeric, boolean) from public, anon;
grant execute on function public.services_set_currency(uuid, text, numeric, boolean) to authenticated;

-- Livret public : + devise du catalogue
create or replace function public.guidebook_public(p_token text)
returns json language sql stable security definer set search_path = public
as $$
  select json_build_object('property', p.name, 'city', p.city, 'whatsapp', p.whatsapp_phone, 'content', g.content,
    'currency', p.services_currency,
    'services', coalesce((select json_agg(json_build_object('id', s.id, 'kind', s.kind, 'name', s.name, 'description', s.description,
                                                             'price_mad', s.price_mad, 'per_person', s.per_person) order by s.position, s.created_at)
                          from services s where s.property_id = p.id and s.active), '[]'::json))
  from guidebooks g join properties p on p.id = g.property_id
  where g.token = p_token and g.published and length(p_token) >= 16
$$;

-- La demande garde la devise du catalogue au moment de la commande
create or replace function private.service_request_currency()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  select services_currency into new.currency from properties where id = new.property_id;
  return new;
end $$;
create trigger service_request_currency before insert on public.service_requests
  for each row execute function private.service_request_currency();
