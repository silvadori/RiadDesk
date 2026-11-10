-- Lien de l'app ménage (état du code responsable) : lisible par le module ménage, pas seulement le propriétaire
drop policy "owners read hk link" on public.housekeeping_links;
create policy "housekeeping module reads hk link" on public.housekeeping_links for select using (private.can(property_id, 'housekeeping'));
