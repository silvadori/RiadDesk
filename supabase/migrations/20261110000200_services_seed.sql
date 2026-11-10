-- Catalogue de départ inséré une seule fois, même si la page le demande deux fois en même temps
create or replace function public.services_seed(p_property uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not private.is_owner(p_property) then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtext('services_seed:' || p_property::text));
  if exists (select 1 from services where property_id = p_property) then return; end if;
  insert into services (property_id, kind, name, description, price_mad, per_person, active, position)
  select p_property, x.kind, x.name, x.description, x.price_mad, x.per_person, x.active, x.position
  from jsonb_to_recordset(p_items) as x(kind text, name jsonb, description jsonb, price_mad numeric, per_person boolean, active boolean, position int)
  limit 20;
end $$;
revoke execute on function public.services_seed(uuid, jsonb) from public, anon;
grant execute on function public.services_seed(uuid, jsonb) to authenticated;
