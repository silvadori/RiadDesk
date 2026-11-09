-- Responsable / gérant du riad
alter table public.properties
  add column manager_first_name text check (manager_first_name is null or length(manager_first_name) <= 80),
  add column manager_last_name text check (manager_last_name is null or length(manager_last_name) <= 80);
