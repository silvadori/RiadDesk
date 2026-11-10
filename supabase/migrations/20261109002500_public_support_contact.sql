-- La landing page (visiteurs non connectés) affiche le contact du support pour le bouton « Parler à un hôtelier »
alter policy "public read pricing" on public.platform_settings using (key in ('pricing', 'support'));
