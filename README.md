# RiadDesk

SaaS de gestion pour riads et locations courte durée au Maroc : calendrier unique par chambre,
synchro iCal Booking / Expedia, messages aux voyageurs en FR / AR / EN envoyés par WhatsApp.

Stack : React 19 + Vite + TypeScript + Tailwind v4, Supabase (Auth, Postgres + RLS, Edge Functions).

## Projet Supabase

- Projet : `riaddesk-app` (ref `sqqsumrmwtanutwbirrk`, région eu-west-3 Paris, org Huityou)
- Migrations appliquées : `init`, `harden` ; Edge Function `ical-export` déployée.
- Auth > URL Configuration : Site URL = `https://riaddesk-427.netlify.app` (production) ; Redirect URLs = `https://riaddesk-427.netlify.app/**` et `http://localhost:5173/**` (développement).

## Démarrer (nouveau projet)

1. Créer un projet sur https://supabase.com (région Europe, la plus proche du Maroc).
2. Dans le SQL Editor, exécuter `supabase/migrations/20261109000000_init.sql`
   (ou `supabase db push` avec la CLI).
3. `cp .env.example .env` puis renseigner l'URL et la clé publique (Project Settings > API).
4. `npm install && npm run dev` → http://localhost:5173
5. Export iCal : `supabase functions deploy ical-export --no-verify-jwt`

## Ce qui est en place (V1)

- Comptes (e-mail + mot de passe), un ou plusieurs riads par utilisateur, rôles owner / staff.
- Chambres, liens iCal importés (stockés) et lien iCal d'export par chambre.
- Calendrier mensuel chambres × jours, clic sur une case pour réserver ou bloquer.
- **Double réservation impossible** : contrainte d'exclusion Postgres sur (chambre, dates).
- Fiche de réservation : voyageur, nationalité, pièce d'identité, montant et acompte en MAD.
- Modèles de messages FR / AR / EN (créés automatiquement) et envoi par lien WhatsApp prérempli.
- Interface FR / AR / EN avec bascule droite-à-gauche pour l'arabe.

## Lot 1 (fonctions inspirées de la concurrence)

- Tableau de bord : checklist de démarrage, KPIs du jour, arrivées / départs, état des chambres.
- Planning 14 jours : prix par nuit (surchargeables), sélection de nuits → réservation, prix ou fermeture à la vente, occupation par jour.
- Source « Agence » en plus de Direct, Booking.com, Expedia.
- Caisse : encaissements espèces / TPE, dépenses avec catégorie, TVA, statut de facture et photo du justificatif (bucket privé `receipts`), fond de caisse.
- Ménage : statut par chambre, départs du jour marqués « à faire » automatiquement.
- Statistiques : occupation, CA, prix moyen, RevPAR, par mois, par chambre, par source.

## Lot 2

- Comptabilité : factures numérotées (F2026-0001…) depuis une réservation + extras, TVA, taxe de séjour, impression PDF ; journal des extras ; dépenses du mois avec TVA récupérable et export CSV ; rapprochement des relevés banque / CMI (import CSV, suggestions par montant et date) ; mentions légales (ICE, IF, RC, patente).
- Équipe & RH : fiches employés (propriétaire seulement), masse salariale, congés et solde indicatif (1,5 j ouvrable / mois).
- Pricing dynamique : week-end, dernière minute, forte demande, saisons, plancher / plafond ; aperçu sur 60 jours puis application au planning.
- Site web : éditeur + page publique `/site/<adresse>` (disponibilités, devis, demande de réservation « En attente », sans paiement).

## Web app Ménage (QR code)

- Dans Ménage : QR code à imprimer (lien secret `/menage/<jeton>`, régénérable) et code PIN du responsable.
- Sur téléphone, sans compte : choix de son prénom parmi les femmes de ménage prévues au planning du jour (vérifié côté serveur) → choix de la chambre → Commencer → réclamation éventuelle avec photo (fuite, casse, manquant, tache, électricité, autre) → Terminer.
- Le responsable valide (« Contrôlée ») ou refuse (« À refaire » + remarque) avec son nom et le PIN ; 5 erreurs de PIN = blocage 15 min.
- L'admin voit le suivi du jour (qui, heures, photos, contrôle) et les réclamations ouvertes à marquer « résolues ».

## Zoho Books (Comptabilité → onglet Zoho Books)

Synchronisation à sens unique RiadDesk → Zoho Books, lancée par « Synchroniser maintenant » (25 éléments par passage) :
factures (client créé si besoin, numéro F2026-xxxx conservé, TVA reliée par taux, taxe de séjour), paiements des factures « Payées »,
factures annulées → « void », dépenses de la caisse (+ photo du justificatif). Journal dans `zoho_sync_log`.

Mise en route (une fois) :
1. https://api-console.zoho.com → Add Client → Server-based Applications.
2. Authorized Redirect URI : `https://sqqsumrmwtanutwbirrk.supabase.co/functions/v1/zoho-callback` ; activer Multi-DC.
3. Supabase → Edge Functions → Secrets : `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`.
4. Dans l'app : Connecter Zoho Books, puis choisir les comptes (dépenses, caisse, banque, dépôt).

Edge Functions : `zoho-api` (JWT requis) et `zoho-callback` (`--no-verify-jwt`). Les jetons Zoho restent dans `zoho_connections`, illisible depuis l'app.

## Synchronisation Planning ↔ Google Sheet

Planning → bouton « Google Sheet » : copie du script `integrations/google-sheet/RiadDesk.gs` (adresse + jeton déjà remplis),
à coller dans la feuille (Extensions → Apps Script), puis menu « RiadDesk → Installer la synchronisation ».

- Feuille → RiadDesk : à chaque modification d'une case, l'onglet du mois est envoyé (`sheet-sync` / `push_month`) ;
  couleur = source (vert Booking, jaune Direct, or Agence, orange Expedia, rouge = annulée, « Fermé » = fermé à la vente).
- RiadDesk → feuille : toutes les minutes, `pull` lit `reservation_changes` (hors changements venus de la feuille) et écrit les cases, puis `ack`.
- Jamais d'écrasement : case occupée par un autre client = note « conflit » + journal ; une modification faite dans RiadDesk
  et pas encore écrite dans la feuille (`sheet_synced_at` nul) ne peut pas être écrasée par la feuille.

## Landing page et abonnements

- `/` (visiteur) et `/landing` : landing FR / AR / EN, tarifs lus dans `platform_settings.pricing` (Gratuit, Pro 299 MAD/mois ou 2 990 MAD/an).
- `/signup?plan=pro&billing=yearly` → inscription → création du riad → page **Abonnement** (`/billing`).
- Paiement : virement bancaire ou CashPlus avec une référence `RD-XXXXXX`, envoi de la photo du reçu (bucket privé `payment-proofs`).
- Validation par l'éditeur dans `/admin` (table `platform_admins`) : activer / prolonger / repasser en Gratuit, RIB et CashPlus éditables.
- Pack Gratuit : 3 chambres max (bloqué en base), pas de connexion Booking.com / Expedia (bloqué en base sur `ical_feeds`).
  Pro : chambres illimitées, Booking / Expedia, site, pricing dynamique, Zoho Books, rapprochement, Google Sheet (écrans réservés au Pro).

## Notifications

Table `notifications` (une ligne par destinataire, `type` + `data` traduits côté client), créée par des déclencheurs SQL :
demande du site web, ajout depuis le Google Sheet, annulation, réclamation / chambre terminée / refusée (ménage),
erreur de synchro (Sheet, Zoho), réponse du support, Pro activé ; pour l'admin : nouvelle demande de support, reçu de paiement.
L'auteur d'une action n'est pas notifié ; anti-doublon d'une heure ; préférences par type (`notification_prefs`).
Temps réel via Supabase Realtime (cloche + bandeau + son), notifications du navigateur en option (Paramètres → Notifications).

**Web Push** (alertes même navigateur fermé) : chaque insertion dans `notifications` appelle l'Edge Function `send-push`
via `pg_net` (en-tête `x-push-secret`, table `push_config`). La fonction génère elle-même ses clés VAPID au premier appel
(`{"action":"init"}`), rend le texte dans la langue de l'appareil et l'envoie aux `push_subscriptions` de l'utilisateur
(abonnements expirés supprimés). Le service worker `public/sw.js` affiche l'alerte ; même `tag` que l'onglet ouvert, donc pas de doublon.
L'appareil est désabonné à la déconnexion. Test : bouton « Tester (envoi depuis le serveur) » ou `select send_test_push()`.

## Prochaines étapes

- Synchro iCal entrante (Booking / Expedia) via une Edge Function planifiée.
- Paiement en ligne (CMI) sur le site, e-mails de confirmation automatiques, anti-spam (captcha) sur les demandes.
- Fiches de paie (CNSS, AMO, IR) avec un comptable.

- Edge Function planifiée (pg_cron) qui lit les `ical_feeds` et crée / annule les réservations importées.
- Liste du jour (arrivées, départs, ménage) et tableau des revenus par mois et par chambre (V2).
- Invitation de membres staff.
