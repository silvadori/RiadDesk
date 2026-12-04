# HotelRunner — guide de mise en route (Riadivo)

Intégration de Riadivo avec le compte **HotelRunner** du riad (premier cas : Riad Dar El Assafir,
dont le moteur de réservation du site est déjà HotelRunner).

**Principe : lecture seule d'abord.** En phase 1, Riadivo récupère uniquement les réservations
HotelRunner (toutes les 10 minutes) et ne modifie **rien** côté HotelRunner : aucun risque pour
le compte du riad, ses tarifs ou ses canaux. L'envoi des disponibilités/tarifs vers HotelRunner
(phase 2) est derrière un interrupteur séparé, désactivé par défaut.

API utilisée : HotelRunner App Manager API, REST JSON v2
(base `https://app.hotelrunner.com/api/v2/apps`, doc : https://developers.hotelrunner.com).
Authentification par propriété : `HR_ID` + `TOKEN` en paramètres de requête.

---

## Phase 0 — Préparation (une seule fois)

### 1. Créer la clé d'application dans HotelRunner

Dans le panneau HotelRunner du riad :

1. **My Property → HotelRunner Apps** → créer une clé d'application (app key) pour Riadivo.
2. La page affiche le **HR_ID** (identifiant de l'établissement) et le **TOKEN**. Les noter.

### 2. Déployer la fonction et la migration (Supabase)

```bash
supabase functions deploy hotelrunner --no-verify-jwt
# puis appliquer la migration supabase/migrations/20261204000004_hotelrunner.sql
# (SQL Editor du dashboard ou supabase db push)
```

### 3. Configurer dans Riadivo

**Paramètres → Canaux → HotelRunner** (propriétaire uniquement) :

1. Saisir le **HR_ID** et le **TOKEN**, cliquer **Enregistrer les identifiants**
   (le TOKEN est stocké côté serveur uniquement, jamais réaffiché).
2. Cliquer **Tester la connexion** : la liste des chambres HotelRunner doit apparaître.
3. **Correspondance des chambres** : relier chaque chambre Riadivo à la chambre HotelRunner
   correspondante. Les réservations des chambres non reliées ne sont pas importées.
4. Activer l'interrupteur **HotelRunner** (en haut de la section). Laisser l'interrupteur
   **« Envoyer les disponibilités et tarifs » désactivé** (phase 1).

## Phase 1 — Lecture seule (vérification)

À partir de l'activation, toutes les 10 minutes :

- Riadivo récupère les nouvelles réservations HotelRunner (site direct, Booking, Expedia…)
  et les crée dans le planning, avec nom, téléphone, e-mail, dates et montant.
- Chaque réservation traitée est **acquittée** auprès de HotelRunner (`message_uid`),
  pour ne pas être renvoyée.
- Les modifications et annulations faites côté HotelRunner sont répercutées
  (statut `cancelled`, jamais de suppression).

**Test de bout en bout :**

1. Créer une réservation test sur le moteur HotelRunner du site (ou attendre une vraie réservation).
2. Attendre ≤ 10 minutes (ou cliquer **Synchroniser maintenant** dans les réglages).
3. Vérifier qu'elle apparaît dans le planning Riadivo, sur la bonne chambre, avec les bonnes dates.
4. Vérifier le journal **Dernières synchronisations** dans les réglages (action `pull_reservations`, statut ✓).
5. Annuler la réservation test côté HotelRunner et vérifier qu'elle passe en « annulée » dans Riadivo.

Si une réservation n'arrive pas : vérifier le mapping de la chambre, puis utiliser
**Resynchronisation complète (30 jours)** (relit les 30 derniers jours, y compris les
réservations déjà acquittées — l'import est idempotent, pas de doublons).

## Cohabitation avec le Google Sheet

Le planning du riad est aussi alimenté par le Google Sheet du manager (fonction `sheet-sync`).
L'intégration HotelRunner est conçue pour ne pas perturber ce flux :

- **Les réservations importées de HotelRunner redescendent automatiquement dans le Google Sheet**
  via le mécanisme `pull` existant de `sheet-sync` (le journal `reservation_changes` les
  marque `origin = 'app'`, comme les réservations créées dans Riadivo). Aucune modification
  de `sheet-sync` n'est nécessaire.
- **Une fois l'API active, le manager ne doit plus saisir manuellement dans la feuille les
  réservations venant de HotelRunner** : elles arrivent toutes seules dans Riadivo, puis dans
  la feuille. La feuille reste l'outil pour les **réservations directes / par téléphone** et
  les **fermetures** (« Fermé »).
- **Si une réservation HotelRunner est quand même saisie à la main dans la feuille** avant
  l'arrivée de l'import : pas de doublon. À l'import, Riadivo cherche une réservation
  existante sur la même chambre, avec des dates qui se chevauchent et un nom de voyageur
  similaire (même normalisation que `sheet-sync` : accents/casse ignorés). Si elle est
  trouvée sans identifiant HotelRunner, elle est **rattachée** : l'identifiant HotelRunner
  est posé dessus et les informations manquantes (téléphone, e-mail, montant) sont
  complétées ; les dates et le nom saisis dans la feuille sont conservés. Les rattachements
  sont comptés dans le journal de synchro (champ `linked`).
- Si la réservation manuelle est déjà rattachée à une autre source (ex. import iCal),
  Riadivo ne l'écrase pas : le cas est compté comme conflit dans le journal.

## Phase 2 — Envoi des disponibilités/tarifs (optionnel, après validation)

N'activer l'interrupteur **« Envoyer les disponibilités et tarifs de Riadivo vers HotelRunner »**
que lorsque la phase 1 est validée depuis plusieurs jours.

> ⚠️ Le push **écrase** les disponibilités et tarifs côté HotelRunner (et donc sur tous les
> canaux connectés : Booking, Expedia, moteur du site…). Avant d'activer, vérifier que les
> tarifs Riadivo (tarif de base + tarifs par nuit) sont à jour et que la devise de vente
> HotelRunner est bien gérée (MAD direct ; EUR converti via le taux EUR du riad ;
> autre devise = disponibilités seules).

Comportement une fois activé :

- Toute création/modification/annulation de réservation dans Riadivo (hors réservations
  importées de HotelRunner, pour éviter les boucles) pousse la disponibilité + le tarif
  de la chambre sur la période concernée.
- **Synchroniser maintenant** pousse 365 jours (par tranches de 90 dates, limite de l'API).
- Disponibilité par chambre HotelRunner = nombre de chambres Riadivo reliées libres ce soir-là ;
  tarif = tarif par nuit Riadivo, sinon tarif de base (minimum si plusieurs chambres reliées).

## Budget d'appels API (limite HotelRunner : 250 requêtes/jour/propriété, 5/min)

| Usage | Appels/jour |
|---|---|
| Pull automatique toutes les 10 min (1 appel par cycle, 50 réservations/page) | 144 |
| Acknowledge (1 par réservation livrée, ~10 réservations/jour) | ~10 |
| Tests de connexion / synchros manuelles (occasionnels) | ~5 |
| Push (phase 2 : 1 appel par changement de réservation ; synchro complète = 5 appels) | variable, faible |
| **Total typique en lecture seule** | **~160 / 250** |

Garde-fous intégrés dans la fonction : espacement ≥ 2,5 s entre appels, plafond de
24 appels par exécution, arrêt propre en cas de HTTP 429 (reprise au cycle suivant).
Si le volume de réservations augmente fortement, passer le cron à 15 minutes
(`riadivo-hotelrunner-pull` dans la migration) ramène le pull à 96 appels/jour.

## Webhook temps réel (optionnel)

HotelRunner peut aussi **pousser** les réservations en temps réel vers une URL (webhook).
La fonction accepte ces appels sur la même URL
(`https://<projet>.supabase.co/functions/v1/hotelrunner`) :

1. Définir le secret Supabase `HOTELRUNNER_WEBHOOK_SECRET` (valeur libre, à garder secrète).
2. Dans HotelRunner, configurer l'URL de notification avec l'en-tête
   `x-hotelrunner-secret: <secret>` (ou le paramètre `?secret=<secret>` si les en-têtes
   ne sont pas configurables).
3. Le payload doit contenir le `hr_id` de l'établissement (ou la réservation elle-même) ;
   le traitement est identique au pull (déduplication, rattachement, acknowledge).

Le polling toutes les 10 minutes reste actif dans tous les cas : il rattrape ce que le
webhook aurait manqué. Le format exact du payload webhook est à confirmer dans la
documentation HotelRunner au moment de la configuration (le parseur accepte une
réservation seule, `{ reservation: … }`, `{ data: … }` ou `{ reservations: […] }`).

## Dépannage

| Symptôme | Piste |
|---|---|
| « Identifiants HotelRunner absents » | HR_ID/TOKEN non enregistrés (Paramètres → Canaux) |
| Erreur 401 HotelRunner | TOKEN révoqué ou HR_ID incorrect : régénérer la clé dans HotelRunner |
| Réservations absentes, journal `unmapped` > 0 | Chambre HotelRunner non reliée dans le mapping |
| Réservation en double suspectée | Vérifier le journal (`linked` = rattachement Google Sheet) ; l'import est idempotent par `external_uid` |
| HTTP 429 | Quota atteint : attendre le cycle suivant ; envisager le cron à 15 min |
| Montants faux | Devise HotelRunner ≠ MAD : vérifier le taux EUR du riad (EUR converti automatiquement) |
