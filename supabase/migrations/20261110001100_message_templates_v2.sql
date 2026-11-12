-- Modèles de messages mis à jour avec les nouvelles fonctionnalités :
-- livret d'accueil {livret}, extras à réserver (transfert, dîner, hammam), lien d'avis {avis}.

create or replace function private.default_templates()
returns table (kind public.template_kind, language public.lang, body text)
language sql immutable
as $$
  values
  ('confirmation'::public.template_kind, 'fr'::public.lang, E'Bonjour {guest_name}, merci pour votre réservation au {property_name} ! 🌿\nVotre séjour : du {check_in} au {check_out} · {room_name}.\nVotre livret d’accueil (accès, Wi-Fi, bonnes adresses, et réservation de vos extras : transfert aéroport, dîner marocain, hammam…) : {livret}\nNous avons hâte de vous accueillir !'),
  ('confirmation', 'en', E'Hello {guest_name}, thank you for booking {property_name}! 🌿\nYour stay: {check_in} to {check_out} · {room_name}.\nYour welcome guide (directions, Wi-Fi, local tips, and extras to book: airport transfer, Moroccan dinner, hammam…): {livret}\nWe look forward to welcoming you!'),
  ('confirmation', 'ar', E'مرحبا {guest_name}، شكرا على حجزكم في {property_name}! 🌿\nإقامتكم: من {check_in} إلى {check_out} · {room_name}.\nدليل الترحيب (الطريق، الواي فاي، العناوين الجيدة، وحجز الخدمات: النقل من المطار، العشاء المغربي، الحمام…): {livret}\nنتطلع لاستقبالكم!'),
  ('arrival', 'fr', E'Bonjour {guest_name}, nous vous attendons le {check_in} au {property_name} ✨\nItinéraire, accès à la médina, horaires et Wi-Fi : tout est dans votre livret d’accueil : {livret}\nVous arrivez en avion ? Nous pouvons venir vous chercher : réservez votre transfert depuis le livret ou répondez à ce message.\nÀ quelle heure pensez-vous arriver ?'),
  ('arrival', 'en', E'Hello {guest_name}, we are expecting you on {check_in} at {property_name} ✨\nDirections, medina access, check-in times and Wi-Fi are all in your welcome guide: {livret}\nArriving by plane? We can pick you up: book your transfer in the guide or reply to this message.\nWhat time do you expect to arrive?'),
  ('arrival', 'ar', E'مرحبا {guest_name}، ننتظركم يوم {check_in} في {property_name} ✨\nالطريق، الدخول إلى المدينة القديمة، المواعيد والواي فاي: كل شيء في دليل الترحيب: {livret}\nتصلون بالطائرة؟ يمكننا استقبالكم: احجزوا النقل من الدليل أو أجيبوا على هذه الرسالة.\nفي أي ساعة تتوقعون الوصول؟'),
  ('reminder', 'fr', E'Bonjour {guest_name}, petit rappel : nous vous attendons demain ({check_in}) au {property_name}.\nÀ quelle heure pensez-vous arriver ?\nEnvie d’un dîner au riad le soir de votre arrivée ? Réservez-le ici : {livret}'),
  ('reminder', 'en', E'Hello {guest_name}, a quick reminder: we are expecting you tomorrow ({check_in}) at {property_name}.\nWhat time will you arrive?\nFancy dinner at the riad on your first evening? Book it here: {livret}'),
  ('reminder', 'ar', E'مرحبا {guest_name}، تذكير: ننتظركم غدا ({check_in}) في {property_name}.\nفي أي ساعة ستصلون؟\nهل ترغبون في عشاء بالرياض في أول مساء؟ احجزوه هنا: {livret}'),
  ('review', 'fr', E'Merci {guest_name} pour votre séjour au {property_name} ! 🙏\nNous espérons que tout s’est bien passé. Pourriez-vous nous donner votre avis ? Cela ne prend qu’une minute : {avis}\nÀ bientôt au Maroc !'),
  ('review', 'en', E'Thank you {guest_name} for staying at {property_name}! 🙏\nWe hope you enjoyed it. Could you tell us how it went? It only takes a minute: {avis}\nSee you soon in Morocco!'),
  ('review', 'ar', E'شكرا {guest_name} على إقامتكم في {property_name}! 🙏\nنتمنى أن تكون إقامتكم قد أعجبتكم. هل يمكنكم مشاركتنا رأيكم؟ لن يستغرق ذلك سوى دقيقة: {avis}\nإلى اللقاء في المغرب!')
$$;

-- Riads existants : seuls les modèles jamais modifiés (textes d'origine) sont remplacés
update public.message_templates t set body = d.body
from private.default_templates() d
where t.kind = d.kind and t.language = d.language
  and t.body in (
    'Bonjour {guest_name}, merci pour votre réservation au {property_name} du {check_in} au {check_out}. Nous avons hâte de vous accueillir !',
    'Hello {guest_name}, thank you for booking {property_name} from {check_in} to {check_out}. We look forward to welcoming you!',
    'مرحبا {guest_name}، شكرا على حجزكم في {property_name} من {check_in} إلى {check_out}. نتطلع لاستقبالكم!',
    'Bonjour {guest_name}, voici les informations pour votre arrivée au {property_name} le {check_in} : …',
    'Hello {guest_name}, here is how to reach {property_name} on {check_in}: …',
    'مرحبا {guest_name}، إليكم معلومات الوصول إلى {property_name} يوم {check_in}: …',
    'Bonjour {guest_name}, petit rappel : nous vous attendons demain ({check_in}) au {property_name}. À quelle heure pensez-vous arriver ?',
    'Hello {guest_name}, a quick reminder: we are expecting you tomorrow ({check_in}) at {property_name}. What time will you arrive?',
    'مرحبا {guest_name}، تذكير: ننتظركم غدا ({check_in}) في {property_name}. في أي ساعة ستصلون؟',
    E'Merci {guest_name} pour votre séjour au {property_name} ! Un avis de votre part nous aiderait beaucoup.\n{avis}',
    E'Thank you {guest_name} for staying at {property_name}! A review would help us a lot.\n{avis}',
    E'شكرا {guest_name} على إقامتكم في {property_name}! رأيكم يساعدنا كثيرا.\n{avis}',
    'Merci {guest_name} pour votre séjour au {property_name} ! Un avis de votre part nous aiderait beaucoup : {avis}',
    'Thank you {guest_name} for staying at {property_name}! A review would help us a lot: {avis}',
    'شكرا {guest_name} على إقامتكم في {property_name}! رأيكم يساعدنا كثيرا: {avis}'
  );

-- Nouveaux riads : les modèles viennent de private.default_templates()
do $$
declare d text;
begin
  d := pg_get_functiondef('public.create_property(text,text,text,public.lang)'::regprocedure);
  d := regexp_replace(d, 'insert into message_templates \(property_id, kind, language, body\) values.*?\);',
    'insert into message_templates (property_id, kind, language, body) select v_id, x.kind, x.language, x.body from private.default_templates() x;');
  if position('private.default_templates()' in d) = 0 then raise exception 'create_property: modèles non remplacés'; end if;
  execute d;
end $$;
