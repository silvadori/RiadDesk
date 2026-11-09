-- Les tarifs sont publics (landing page) ; les coordonnées de paiement restent réservées aux comptes connectés
create policy "public read pricing" on public.platform_settings for select to anon using (key = 'pricing');
