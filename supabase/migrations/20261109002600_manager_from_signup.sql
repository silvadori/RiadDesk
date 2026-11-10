-- Création d'un riad : le prénom / nom saisis à l'inscription deviennent le responsable / gérant du riad
create or replace function private.fill_manager_from_owner()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v_meta jsonb;
begin
  if new.role <> 'owner' then return new; end if;
  select raw_user_meta_data into v_meta from auth.users where id = new.user_id;
  update properties
     set manager_first_name = coalesce(manager_first_name, nullif(left(trim(v_meta->>'first_name'), 80), '')),
         manager_last_name  = coalesce(manager_last_name,  nullif(left(trim(v_meta->>'last_name'), 80), ''))
   where id = new.property_id;
  return new;
end $$;
create trigger property_members_fill_manager after insert on public.property_members
  for each row execute function private.fill_manager_from_owner();
