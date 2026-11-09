-- Durcissement après les alertes du linter Supabase

-- 1. Fonctions de contrôle d'accès : hors du schéma exposé par l'API
create schema if not exists private;
grant usage on schema private to authenticated;
alter function public.is_member(uuid) set schema private;
alter function public.is_owner(uuid) set schema private;
revoke execute on function private.is_member(uuid) from public, anon;
revoke execute on function private.is_owner(uuid) from public, anon;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.is_owner(uuid) to authenticated;

-- 2. create_property : réservé aux utilisateurs connectés
revoke execute on function public.create_property(text, text, text, public.lang) from public, anon;
grant execute on function public.create_property(text, text, text, public.lang) to authenticated;

-- 3. search_path figé sur les fonctions de trigger
alter function public.touch_updated_at() set search_path = public;
alter function public.check_reservation_room() set search_path = public;

-- 4. Extension hors du schéma public
create schema if not exists extensions;
alter extension btree_gist set schema extensions;
