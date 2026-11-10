-- Maintenance : la catégorie « Wi-Fi » devient « Informatique » (imprimante, réseau / Wi-Fi, PC)
-- et nouveau métier « Technicien informatique » pour les artisans.
alter table public.maintenance_tickets drop constraint maintenance_tickets_category_check;
update public.maintenance_tickets set category = 'it' where category = 'wifi';
alter table public.maintenance_tickets add constraint maintenance_tickets_category_check
  check (category in ('leak', 'plumbing', 'electric', 'ac', 'water_heater', 'broken', 'appliance', 'painting', 'it', 'other'));

alter table public.contractors drop constraint contractors_trade_check;
alter table public.contractors add constraint contractors_trade_check
  check (trade in ('plumber', 'electrician', 'ac', 'carpenter', 'painter', 'mason', 'locksmith', 'appliance', 'it', 'other'));
