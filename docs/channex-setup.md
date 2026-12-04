# Riadivo × Channex — guide de mise en service (sandbox puis production)

Ce guide explique comment brancher le channel manager Channex sur Riadivo.
Le code est déjà développé (branche `channel-manager-channex`) : il ne reste
que les étapes ci-dessous, dans l'ordre. Durée estimée : 30 à 45 minutes en
sandbox, hors délais d'approbation des canaux côté OTA.

## Ce qui est déjà en place dans le code

- **Edge Function `channex`** (`supabase/functions/channex/index.ts`) :
  envoi des disponibilités (`POST /availability`), envoi des tarifs
  (`POST /restrictions`), récupération des réservations (Booking Revision
  Feed + acquittement), réception des webhooks booking, test de connexion.
- **Migration** `supabase/migrations/20261204000003_channel_manager_channex.sql` :
  colonnes `channex_property_id` / `channex_enabled` sur `properties`,
  tables `channex_room_mappings` et `channex_sync_log`, déclencheur qui
  pousse les disponibilités à chaque changement de réservation, et
  récupération de secours des réservations toutes les 15 minutes.
- **Interface** : Paramètres → onglet **Canaux** (propriétaire uniquement) :
  activation, ID de property, test de connexion, correspondance des
  chambres, bouton « Synchroniser maintenant », journal de synchro.

## Étape 1 — Créer le compte Channex sandbox (gratuit)

1. Inscription sur **https://staging.channex.io/** (serveur de test, gratuit,
   sans carte bancaire).
2. Créer une **property** de test dans l'extranet (un riad fictif), avec
   2 ou 3 **room types** et un **rate plan** par room type.
3. Aller dans le **profil utilisateur** (https://staging.channex.io/user_profile)
   et générer une **clé API** (« 1 clé pour toutes les properties » suffit).
   Noter la clé : elle ne sera plus affichée ensuite.
4. Noter l'**ID de la property** de test (visible dans l'extranet, ou via le
   bouton « Tester la connexion » de Riadivo à l'étape 5).

> Channex fournit aussi des comptes de test Booking.com et Airbnb pour
> simuler de vraies réservations OTA en sandbox :
> https://docs.channex.io/guides/test-account-for-booking.com et
> https://docs.channex.io/guides/test-accounts-for-airbnb

## Étape 2 — Déployer la fonction et appliquer la migration

```bash
supabase functions deploy channex --no-verify-jwt
```

Puis appliquer la migration `20261204000003_channel_manager_channex.sql`
(SQL Editor du dashboard Supabase, ou `supabase db push`).

## Étape 3 — Configurer les secrets Supabase

Dashboard Supabase → Edge Functions → Secrets (ou `supabase secrets set`) :

| Secret | Valeur |
| --- | --- |
| `CHANNEX_API_KEY` | La clé API générée à l'étape 1 |
| `CHANNEX_BASE_URL` | `https://staging.channex.io/api/v1` (sandbox) — c'est aussi la valeur par défaut si le secret est absent |
| `CHANNEX_WEBHOOK_SECRET` | Une longue chaîne aléatoire de votre choix (voir étape 4) |

## Étape 4 — Configurer le webhook Channex

Le webhook sert à recevoir les réservations en temps réel. Deux mécanismes
d'authentification sont acceptés par la fonction, au choix :

**Option A — signature HMAC (recommandée par Channex)**
1. Créer une *signing key* via l'API Channex
   (`POST /api/v1/signing_keys`, voir
   https://docs.channex.io/api-v.1-documentation/webhook-collection/hmac-signing).
   Le secret complet n'est retourné qu'une seule fois : le copier
   immédiatement dans le secret Supabase `CHANNEX_WEBHOOK_SECRET`.
2. Créer le webhook avec `is_signed: true` et `signing_key_id`.

**Option B — en-tête partagé (plus simple pour démarrer en sandbox)**
Créer le webhook avec un en-tête personnalisé :
`headers: { "x-channex-webhook-secret": "<votre secret>" }` et mettre la même
valeur dans `CHANNEX_WEBHOOK_SECRET`.

Dans les deux cas, le webhook à créer (via l'interface
https://staging.channex.io/organization/webhooks/global ou l'API
`POST /api/v1/webhooks`) :

```json
{
  "webhook": {
    "callback_url": "https://sqqsumrmwtanutwbirrk.supabase.co/functions/v1/channex",
    "event_mask": "booking_new;booking_modification;booking_cancellation",
    "property_id": null,
    "is_global": true,
    "is_active": true,
    "send_data": true
  }
}
```

> `send_data: true` est important : le payload contient alors `revision_id`,
> que la fonction relit via l'API avant d'acquitter. Même sans payload, le
> webhook déclenche une récupération du feed : la réservation arrive quand même.

## Étape 5 — Configurer Riadivo

1. Dans Riadivo : **Paramètres → Canaux**.
2. Cliquer **« Tester la connexion »** : la liste des properties Channex
   s'affiche ; choisir la property de test (ou coller son ID à la main).
3. Activer l'interrupteur **Channex**.
4. Dans le tableau de correspondance, associer chaque chambre Riadivo à un
   **room type** Channex et à son **rate plan**.
5. Cliquer **« Synchroniser maintenant »** : les disponibilités (365 jours)
   et les tarifs partent vers Channex, et les réservations en attente sont
   récupérées. Vérifier le résultat dans l'extranet Channex (onglet ARI).

## Étape 6 — Tester de bout en bout

1. **Réservation entrante** : créer une réservation de test (compte test
   Booking/Airbnb de Channex, ou réservation manuelle dans l'extranet
   Channex). Elle doit apparaître dans Riadivo en quelques secondes
   (webhook), ou au plus tard au prochain passage du filet de sécurité
   (15 min). Vérifier le journal dans Paramètres → Canaux.
2. **Disponibilité sortante** : créer une réservation directe dans Riadivo
   sur une chambre mappée → la disponibilité de cette nuit passe à 0 dans
   Channex (déclencheur automatique).
3. **Annulation** : annuler la réservation de test côté OTA → la réservation
   Riadivo passe en « annulée » (jamais supprimée).
4. **Conflit** : si une réservation OTA chevauche un séjour direct existant,
   elle est comptée comme conflit dans le journal et n'écrase rien
   (contrainte anti-double-réservation).

## Étape 7 — Bascule production (au 3e client Pro payant)

Le coût Channex production est de **130 $/mois de plateforme + 7 $/mois par
hôtel connecté** (≈ 70 MAD par riad, absorbé par le plan Pro à 549 MAD ;
les 130 $ fixes sont couverts par ~3 clients Pro).

1. Créer le compte production sur https://app.channex.io et générer une clé
   API production.
2. Remplacer les secrets Supabase : `CHANNEX_API_KEY` (clé prod) et
   `CHANNEX_BASE_URL=https://app.channex.io/api/v1`. Régénérer aussi un
   `CHANNEX_WEBHOOK_SECRET` propre à la production et recréer le webhook
   sur le compte production.
3. Recréer les properties/room types/rate plans réels dans Channex
   production, puis refaire la correspondance dans Riadivo
   (Paramètres → Canaux) et « Synchroniser maintenant ».
4. Connecter les canaux (Booking.com, Expedia, Airbnb…) depuis l'extranet
   Channex ou via l'écran de mapping Channex, riad par riad.
5. Laisser l'iCal actif en secours pendant la transition, puis le désactiver
   canal par canal une fois la synchro API vérifiée.
6. Suivre la **certification PMS** Channex
   (https://docs.channex.io/api-v.1-documentation/pms-certification-tests)
   avant l'ouverture aux premiers riads clients.

## Limites connues de cette première version

- Les **restrictions** (séjour minimum, fermé à l'arrivée/départ, stop sell)
  ne sont pas encore poussées : seuls les tarifs partent via
  `POST /restrictions`. Les champs existent côté Channex, il faudra une UI
  de restrictions dans Riadivo.
- Les **montants** des réservations OTA sont convertis en MAD uniquement
  pour l'EUR (taux `eur_rate` du riad) ; les autres devises sont reprises
  telles quelles, avec le montant d'origine dans les notes.
- Airbnb n'existe pas comme source dans Riadivo : ses réservations arrivent
  en source « autre » (le canal d'origine est indiqué dans les notes).
- Une réservation OTA multi-chambres crée une réservation Riadivo par
  chambre (suffixe `:0`, `:1`… dans l'identifiant externe).
- Les données de carte bancaire (garantie) ne sont ni récupérées ni stockées
  (périmètre PCI hors de portée pour l'instant).
