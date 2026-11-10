-- App ménage : seules les personnes de l'équipe « Ménage » prévues aujourd'hui (pas la réception)
create or replace function private.hk_team_today(p_property uuid)
returns text[] language sql stable security definer set search_path = public
as $$
  select case when not exists (select 1 from staff where property_id = p_property and active) then null
    else coalesce((select array_agg(private.staff_label(s) order by private.staff_label(s))
                   from staff s
                   where s.property_id = p_property and s.team = 'housekeeping'
                     and private.staff_works_on(s, private.hk_today())), '{}') end
$$;
revoke execute on function private.hk_team_today(uuid) from public, anon, authenticated;
