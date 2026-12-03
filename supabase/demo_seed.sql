-- Riadivo : données du compte démo public (riad fictif « Riad Démo »).
-- À exécuter dans le SQL Editor Supabase APRÈS avoir créé l'utilisateur demo@riadivo.app
-- (Authentication → Users → Add user, mot de passe RiadivoDemo2026!, e-mail confirmé).
-- Idempotent : supprime l'ancien riad démo (cascade) et le recrée avec des dates
-- relatives à current_date, donc toujours « frais ». Réexécutable pour réinitialiser la démo.

do $$
declare
  v_user uuid;
  v_prop uuid;
  r1 uuid; r2 uuid; r3 uuid; r4 uuid; r5 uuid; r6 uuid; r7 uuid; r8 uuid;
  v_res uuid;
begin
  select id into v_user from auth.users where email = 'demo@riadivo.app';
  if v_user is null then
    raise exception 'Utilisateur demo@riadivo.app introuvable : créez-le d''abord dans Authentication → Users.';
  end if;

  -- Réinitialisation
  delete from public.properties where name = 'Riad Démo';

  insert into public.properties (name, city, whatsapp_phone, default_language)
  values ('Riad Démo', 'Marrakech', '212612345678', 'fr')
  returning id into v_prop;

  insert into public.property_members (property_id, user_id, role) values (v_prop, v_user, 'owner');

  -- Modèles de messages par défaut (comme create_property)
  insert into public.message_templates (property_id, kind, language, body) values
  (v_prop, 'confirmation', 'fr', 'Bonjour {guest_name}, merci pour votre réservation au {property_name} du {check_in} au {check_out}. Nous avons hâte de vous accueillir !'),
  (v_prop, 'confirmation', 'en', 'Hello {guest_name}, thank you for booking {property_name} from {check_in} to {check_out}. We look forward to welcoming you!'),
  (v_prop, 'confirmation', 'ar', 'مرحبا {guest_name}، شكرا على حجزكم في {property_name} من {check_in} إلى {check_out}. نتطلع لاستقبالكم!'),
  (v_prop, 'arrival', 'fr', 'Bonjour {guest_name}, voici les informations pour votre arrivée au {property_name} le {check_in} : …'),
  (v_prop, 'arrival', 'en', 'Hello {guest_name}, here is how to reach {property_name} on {check_in}: …'),
  (v_prop, 'arrival', 'ar', 'مرحبا {guest_name}، إليكم معلومات الوصول إلى {property_name} يوم {check_in}: …'),
  (v_prop, 'reminder', 'fr', 'Bonjour {guest_name}, petit rappel : nous vous attendons demain ({check_in}) au {property_name}. À quelle heure pensez-vous arriver ?'),
  (v_prop, 'reminder', 'en', 'Hello {guest_name}, a quick reminder: we are expecting you tomorrow ({check_in}) at {property_name}. What time will you arrive?'),
  (v_prop, 'reminder', 'ar', 'مرحبا {guest_name}، تذكير: ننتظركم غدا ({check_in}) في {property_name}. في أي ساعة ستصلون؟'),
  (v_prop, 'review', 'fr', 'Merci {guest_name} pour votre séjour au {property_name} ! Un avis de votre part nous aiderait beaucoup.'),
  (v_prop, 'review', 'en', 'Thank you {guest_name} for staying at {property_name}! A review would help us a lot.'),
  (v_prop, 'review', 'ar', 'شكرا {guest_name} على إقامتكم في {property_name}! رأيكم يساعدنا كثيرا.');

  -- 8 chambres
  insert into public.rooms (property_id, name, capacity, base_price_mad, position) values
  (v_prop, 'Suite Atlas', 3, 1450, 1) returning id into r1;
  insert into public.rooms (property_id, name, capacity, base_price_mad, position) values
  (v_prop, 'Chambre Majorelle', 2, 890, 2) returning id into r2;
  insert into public.rooms (property_id, name, capacity, base_price_mad, position) values
  (v_prop, 'Chambre Safran', 2, 790, 3) returning id into r3;
  insert into public.rooms (property_id, name, capacity, base_price_mad, position) values
  (v_prop, 'Chambre Cèdre', 2, 720, 4) returning id into r4;
  insert into public.rooms (property_id, name, capacity, base_price_mad, position) values
  (v_prop, 'Chambre Jasmin', 2, 690, 5) returning id into r5;
  insert into public.rooms (property_id, name, capacity, base_price_mad, position) values
  (v_prop, 'Suite Patio', 4, 1650, 6) returning id into r6;
  insert into public.rooms (property_id, name, capacity, base_price_mad, position) values
  (v_prop, 'Chambre Zellige', 2, 640, 7) returning id into r7;
  insert into public.rooms (property_id, name, capacity, base_price_mad, position) values
  (v_prop, 'Chambre Oranger', 2, 610, 8) returning id into r8;

  -- Réservations : passé récent, séjour en cours, arrivées à venir (dates relatives)
  insert into public.reservations (property_id, room_id, source, status, guest_name, guest_phone, nationality, guests, language, check_in, check_out, amount_mad, deposit_paid_mad, notes) values
  (v_prop, r1, 'direct', 'confirmed', 'Famille Benali', '212661234567', 'Marocaine', 3, 'fr', current_date - 2, current_date + 3, 7250, 2000, 'Arrivée tardive, lit bébé demandé.'),
  (v_prop, r2, 'booking', 'confirmed', 'Emma Laurent', '33612345678', 'Française', 2, 'fr', current_date - 1, current_date + 2, 2670, 0, 'Petit-déjeuner en terrasse.'),
  (v_prop, r3, 'direct', 'confirmed', 'Youssef El Amrani', '212662345678', 'Marocaine', 2, 'fr', current_date, current_date + 2, 1580, 500, null),
  (v_prop, r6, 'booking', 'confirmed', 'Famille Garcia', '34612345678', 'Espagnole', 4, 'en', current_date + 1, current_date + 5, 6600, 1650, 'Deux enfants, excursion désert le 2e jour.'),
  (v_prop, r4, 'direct', 'confirmed', 'Sarah Cohen', '972501234567', 'Israélienne', 1, 'en', current_date + 2, current_date + 4, 1440, 0, 'Arrivée par le train de 18h.'),
  (v_prop, r5, 'booking', 'pending', 'Lucas Meyer', '491701234567', 'Allemande', 2, 'en', current_date + 3, current_date + 6, 2070, 0, 'En attente de confirmation.'),
  (v_prop, r7, 'direct', 'confirmed', 'Nadia Berrada', '212663456789', 'Marocaine', 2, 'fr', current_date + 4, current_date + 7, 1920, 640, null),
  (v_prop, r8, 'expedia', 'confirmed', 'James Wilson', '447700900123', 'Britannique', 2, 'en', current_date + 5, current_date + 8, 1830, 0, null),
  (v_prop, r2, 'direct', 'confirmed', 'Claire Dubois', '33698765432', 'Française', 2, 'fr', current_date + 3, current_date + 5, 1780, 890, 'Anniversaire de mariage.'),
  (v_prop, r1, 'booking', 'confirmed', 'Omar Haddad', '212664567890', 'Marocaine', 2, 'fr', current_date + 5, current_date + 7, 2900, 0, null),
  (v_prop, r3, 'direct', 'cancelled', 'Anna Petrova', '79161234567', 'Russe', 2, 'en', current_date + 6, current_date + 8, 1580, 0, 'Annulée par la cliente.'),
  (v_prop, r4, 'direct', 'confirmed', 'Mehdi Alaoui', '212665678901', 'Marocaine', 2, 'fr', current_date - 5, current_date - 2, 2160, 2160, 'Séjour terminé.'),
  (v_prop, r5, 'booking', 'confirmed', 'Sophie Martin', '33655555555', 'Française', 2, 'fr', current_date - 4, current_date - 1, 2070, 2070, 'Séjour terminé.'),
  (v_prop, r6, 'direct', 'confirmed', 'Famille Trabelsi', '21698123456', 'Tunisienne', 4, 'fr', current_date - 7, current_date - 3, 6600, 6600, 'Séjour terminé.');

  -- Caisse : fond de caisse, encaissements et dépenses des derniers jours
  insert into public.cash_movements (property_id, occurred_on, kind, method, amount_mad, label, category, created_by) values
  (v_prop, current_date - 7, 'float', 'cash', 2000, 'Fond de caisse', null, v_user),
  (v_prop, current_date - 3, 'income', 'cash', 6600, 'Séjour Famille Trabelsi (Suite Patio)', 'Hébergement', v_user),
  (v_prop, current_date - 2, 'income', 'card', 2160, 'Séjour Mehdi Alaoui (Chambre Cèdre)', 'Hébergement', v_user),
  (v_prop, current_date - 2, 'expense', 'cash', 450, 'Marché : fruits et légumes', 'Cuisine', v_user),
  (v_prop, current_date - 1, 'income', 'cash', 2070, 'Séjour Sophie Martin (Chambre Jasmin)', 'Hébergement', v_user),
  (v_prop, current_date - 1, 'expense', 'cash', 180, 'Produits d''entretien', 'Ménage', v_user),
  (v_prop, current_date, 'income', 'cash', 500, 'Acompte Youssef El Amrani', 'Hébergement', v_user),
  (v_prop, current_date, 'income', 'cash', 120, 'Thé et pâtisseries (vente comptoir)', 'Restauration', v_user),
  (v_prop, current_date, 'expense', 'cash', 90, 'Taxi courses', 'Divers', v_user);

  -- État ménage des chambres
  insert into public.room_cleaning (room_id, status, note) values
  (r1, 'inspected', null),
  (r2, 'clean', null),
  (r3, 'in_progress', 'Arrivée prévue aujourd''hui'),
  (r4, 'dirty', 'Départ ce matin'),
  (r5, 'clean', null),
  (r6, 'inspected', null),
  (r7, 'clean', null),
  (r8, 'dirty', null);

  -- Tâches ménage du jour
  insert into public.hk_tasks (property_id, room_id, task_date, cleaner_name, started_at, finished_at, supervisor_name, inspected_at, result) values
  (v_prop, r4, current_date, 'Fatima', null, null, null, null, null),
  (v_prop, r8, current_date, 'Fatima', null, null, null, null, null),
  (v_prop, r3, current_date, 'Khadija', now() - interval '40 minutes', null, null, null, null),
  (v_prop, r2, current_date - 1, 'Khadija', now() - interval '1 day 2 hours', now() - interval '1 day 1 hour', 'Sanaa', now() - interval '1 day 30 minutes', 'approved'),
  (v_prop, r6, current_date - 1, 'Fatima', now() - interval '1 day 3 hours', now() - interval '1 day 2 hours', 'Sanaa', now() - interval '1 day 1 hour', 'approved');

  raise notice 'Démo créée : propriété %', v_prop;
end $$;
