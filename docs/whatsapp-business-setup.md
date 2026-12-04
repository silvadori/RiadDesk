# WhatsApp Business voyageurs — guide de mise en route

Riadivo peut envoyer automatiquement des messages WhatsApp à vos voyageurs :

| Message | Quand | Modèle Meta |
|---|---|---|
| Confirmation de réservation | À la création d'une réservation **directe** confirmée | `riadivo_confirmation_reservation` |
| Rappel d'enregistrement | La veille de l'arrivée (9 h, heure du Maroc), avec le lien personnel d'enregistrement en ligne | `riadivo_rappel_enregistrement` |
| Bienvenue | Le jour de l'arrivée (9 h) | `riadivo_bienvenue` |
| Demande d'avis | Le lendemain du départ (9 h), avec le lien personnel d'avis | `riadivo_demande_avis` |

La langue du message suit la langue de la réservation (français, anglais ou arabe) ; si le modèle n'existe pas dans cette langue, Riadivo renvoie en français. Chaque message ne part qu'une fois par réservation (journal `whatsapp_log`).

> La même application Meta sert aussi aux alertes propriétaire existantes (modèle `riadivo_nouvelle_panne`, voir l'en-tête de `supabase/functions/send-whatsapp/index.ts`).

## Prérequis

- Un compte **Meta Business** (business.facebook.com) pour l'entreprise.
- Un **numéro de téléphone dédié** WhatsApp Business. Attention : un numéro déjà utilisé dans l'application WhatsApp classique (ou WhatsApp Business sur téléphone) doit d'abord être supprimé de l'application ou migré — il ne peut pas être sur les deux à la fois. Le plus simple : un numéro neuf (carte SIM ou numéro virtuel compatible SMS/appel de vérification).

## Étape 1 — Créer l'application Meta

1. Allez sur [developers.facebook.com](https://developers.facebook.com) → **Mes applications** → **Créer une application**.
2. Type : **Entreprise** (Business). Nommez-la par exemple « Riadivo ».
3. Dans le tableau de bord de l'application, ajoutez le produit **WhatsApp** → **Configurer**.
4. Associez votre compte WhatsApp Business (WABA) et le numéro dédié ; vérifiez le numéro par SMS ou appel.
5. Dans **WhatsApp → Configuration de l'API**, notez l'**identifiant du numéro de téléphone** (Phone number ID) : c'est la valeur `WHATSAPP_PHONE_NUMBER_ID`.

## Étape 2 — Créer un jeton d'accès permanent

Le jeton affiché dans la configuration de l'API expire vite (24 h). Pour la production, créez un **utilisateur système** :

1. [business.facebook.com](https://business.facebook.com) → **Paramètres d'entreprise** → **Utilisateurs système** → **Ajouter** (rôle Administrateur).
2. **Ajouter des actifs** : l'application « Riadivo » et le compte WhatsApp Business, avec contrôle total.
3. **Générer un nouveau jeton** pour l'application « Riadivo », avec les autorisations `whatsapp_business_messaging` et `whatsapp_business_management`, sans expiration.
4. Copiez le jeton : c'est la valeur `WHATSAPP_TOKEN`. Conservez-le comme un mot de passe (il ne s'affiche qu'une fois).

## Étape 3 — Créer les 4 modèles de messages

Dans **WhatsApp Manager** (business.facebook.com → WhatsApp Manager → **Modèles de messages**) → **Créer un modèle** :

- Catégorie : **Utilitaire** (Utility) — ces messages sont transactionnels, pas promotionnels.
- Créez chaque modèle en **français**, puis ajoutez les traductions **anglais** et **arabe** (même nom, langue différente).
- Respectez les règles Meta : pas de variable en tout début ou toute fin de texte, pas deux variables consécutives.
- L'approbation prend de quelques minutes à 24 h.

### 1. `riadivo_confirmation_reservation`

Variables : `{{1}}` prénom du voyageur · `{{2}}` nom du riad · `{{3}}` date d'arrivée · `{{4}}` date de départ

- **FR** : Bonjour {{1}}, votre réservation au {{2}} est confirmée : arrivée le {{3}}, départ le {{4}}. Nous avons hâte de vous accueillir !
- **EN** : Hello {{1}}, your booking at {{2}} is confirmed: check-in on {{3}}, check-out on {{4}}. We look forward to welcoming you!
- **AR** : مرحبًا {{1}}، تم تأكيد حجزكم في {{2}}: الوصول يوم {{3}} والمغادرة يوم {{4}}. نتطلع إلى استقبالكم!

Exemple de valeurs à fournir à Meta : {{1}} = Salma · {{2}} = Riad Dar El Assafir · {{3}} = 12 décembre 2026 · {{4}} = 15 décembre 2026

### 2. `riadivo_rappel_enregistrement`

Variables : `{{1}}` prénom · `{{2}}` riad · `{{3}}` date d'arrivée · `{{4}}` lien d'enregistrement en ligne

- **FR** : Bonjour {{1}}, votre arrivée au {{2}} est prévue demain, le {{3}}. Pour gagner du temps à la réception, remplissez votre enregistrement en ligne : {{4}}
- **EN** : Hello {{1}}, your arrival at {{2}} is tomorrow, {{3}}. To save time at reception, please complete your online check-in: {{4}}
- **AR** : مرحبًا {{1}}، وصولكم إلى {{2}} مقرر غدًا، يوم {{3}}. لتوفير الوقت عند الاستقبال، املؤوا تسجيلكم عبر الإنترنت: {{4}}

Exemple : {{4}} = https://riadivo.netlify.app/enregistrement/00000000-0000-0000-0000-000000000000

### 3. `riadivo_bienvenue`

Variables : `{{1}}` prénom · `{{2}}` riad · `{{3}}` lien d'enregistrement en ligne

- **FR** : Bonjour {{1}}, bienvenue au {{2}} ! Si ce n'est pas encore fait, complétez votre enregistrement ici : {{3}}. Pour toute question pendant votre séjour, répondez simplement à ce message. Bon séjour !
- **EN** : Hello {{1}}, welcome to {{2}}! If you haven't yet, please complete your check-in here: {{3}}. For any question during your stay, simply reply to this message. Enjoy your stay!
- **AR** : مرحبًا {{1}}، مرحبًا بكم في {{2}}! إذا لم تقوموا بذلك بعد، أكملوا تسجيلكم هنا: {{3}}. لأي سؤال خلال إقامتكم، ردّوا ببساطة على هذه الرسالة. إقامة سعيدة!

### 4. `riadivo_demande_avis`

Variables : `{{1}}` prénom · `{{2}}` riad · `{{3}}` lien d'avis personnel

- **FR** : Bonjour {{1}}, merci pour votre séjour au {{2}} ! Votre avis compte beaucoup pour nous, pouvez-vous prendre une minute pour le partager ? {{3}}
- **EN** : Hello {{1}}, thank you for staying at {{2}}! Your feedback means a lot to us, could you take a minute to share it? {{3}}
- **AR** : مرحبًا {{1}}، شكرًا لإقامتكم في {{2}}! رأيكم يهمنا كثيرًا، هل يمكنكم تخصيص دقيقة لمشاركته؟ {{3}}

Exemple : {{3}} = https://riadivo.netlify.app/avis/0123456789abcdef0123456789abcdef?r=00000000-0000-0000-0000-000000000000

## Étape 4 — Configurer Supabase

1. **Déployer la fonction** (si ce n'est pas déjà fait) :
   ```bash
   supabase functions deploy send-whatsapp --no-verify-jwt
   ```
2. **Secrets** (dashboard Supabase → Edge Functions → Secrets) :
   - `WHATSAPP_TOKEN` = le jeton permanent de l'étape 2
   - `WHATSAPP_PHONE_NUMBER_ID` = l'identifiant du numéro de l'étape 1 (numéro global par défaut)
   - `APP_BASE_URL` = l'URL publique de l'app si elle diffère de `https://riadivo.netlify.app` (ex. futur domaine riadivo.com) — sert à construire les liens d'enregistrement et d'avis envoyés aux voyageurs.
3. **Appliquer la migration** `supabase/migrations/20261204000002_whatsapp_voyageurs.sql` (SQL Editor ou `supabase db push`).

## Étape 5 — Activer dans Riadivo

Dans l'app : **Paramètres → Notifications → WhatsApp Business (voyageurs)** :

- Activez l'interrupteur pour le riad.
- Si ce riad envoie depuis **son propre numéro** WhatsApp Business (différent du numéro global), renseignez son identifiant de numéro ; sinon laissez le champ vide.

Les messages partent ensuite automatiquement. Le journal des envois (succès et erreurs) est visible dans le même écran, section « Derniers envois » des alertes WhatsApp.

## Étape 6 — Tester

1. Créez une réservation **directe** de test avec **votre propre numéro** de téléphone comme numéro du voyageur, arrivée demain : vous devez recevoir la confirmation immédiatement, puis le rappel le lendemain à 9 h (heure du Maroc).
2. Pour tester un message précis sans attendre, utilisez la fonction SQL (SQL Editor Supabase, en tant que propriétaire) :
   ```sql
   select public.whatsapp_guest_test(
     '<id du riad>', '<id de la réservation>', 'checkin_reminder'
   );
   ```
   Types acceptés : `booking_confirmation`, `checkin_reminder`, `welcome`, `review_request`.
3. Vérifiez le résultat dans la table `whatsapp_log` (statut `sent` ou `error` avec le message d'erreur Meta).

## Dépannage

| Erreur Meta | Cause probable | Solution |
|---|---|---|
| `132001` Template name does not exist | Modèle pas encore approuvé, ou absent dans la langue demandée | Attendre l'approbation ; vérifier le nom exact et la langue dans WhatsApp Manager |
| `131030` Recipient phone number not in allowed list | L'application est en mode test (numéro de test Meta) | Ajouter le numéro dans la liste des destinataires de test, ou passer l'application en production |
| `190` Invalid OAuth access token | Jeton expiré ou révoqué | Régénérer un jeton permanent (étape 2) et mettre à jour le secret |
| `131047` Re-engagement message | Fenêtre de 24 h dépassée sans modèle | Les messages Riadivo utilisent des modèles Utilitaire, donc autorisés hors fenêtre ; si l'erreur apparaît, vérifier que le modèle est bien en catégorie Utilitaire |

## Coûts

Meta facture les messages modèle **par message livré**, selon le pays du destinataire (les modèles Utilitaire sont les moins chers). Vérifiez la grille à jour dans WhatsApp Manager → Facturation. Aucun coût côté Riadivo : les envois passent par la même fonction Edge que les alertes propriétaire.

## Notes

- **Anti-doublon** : un même message ne part qu'une fois par réservation, même si la tâche quotidienne repasse.
- **Réservations OTA** (Booking, Airbnb…) : pas de confirmation WhatsApp (la plateforme confirme déjà), mais rappel, bienvenue et demande d'avis partent si le numéro du voyageur est renseigné.
- **Désactivation** : l'interrupteur par riad coupe tous les messages voyageurs sans toucher aux alertes propriétaire.
