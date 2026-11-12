import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo, Wordmark } from '../components/Layout'
import { LEGAL, type LegalKey } from '../lib/legal'

/** Valeur légale, ou « [à compléter] » en surbrillance si elle n'est pas encore renseignée */
function V({ k }: { k: LegalKey }) {
  const v = LEGAL[k]
  return v ? <>{v}</> : <mark className="rounded bg-amber-100 px-1 text-amber-900">[à compléter]</mark>
}

const Mail = () => (
  <a href={`mailto:${LEGAL.email}`} className="font-medium text-brand-600 underline-offset-2 hover:underline">
    {LEGAL.email}
  </a>
)

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-semibold text-ink">{title}</h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-ink-soft [&_li]:ms-5 [&_li]:list-disc [&_ul]:space-y-1.5">{children}</div>
    </section>
  )
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  const { t, i18n } = useTranslation()
  useEffect(() => {
    document.title = `${title} · RiadDesk`
    window.scrollTo(0, 0)
  }, [title])
  const date = new Date(LEGAL.updated).toLocaleDateString(i18n.language.slice(0, 2) === 'ar' ? 'ar-MA' : i18n.language.slice(0, 2) === 'en' ? 'en-GB' : 'fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  return (
    <div className="min-h-screen bg-sand-100">
      <header className="border-b border-sand-200 bg-sand-50">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-5 py-4">
          <Link to="/" className="flex items-center gap-2 text-ink">
            <Logo className="h-8 w-8" />
            <Wordmark className="text-lg" />
          </Link>
          <div className="ms-auto">
            <LanguageSwitcher />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-8 px-5 py-10">
        <div>
          <Link to="/" className="text-sm text-stone-500 hover:text-ink">
            ← {t('legal.back')}
          </Link>
          <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight text-ink">{title}</h1>
          <p className="mt-2 text-sm text-stone-500">{t('legal.updated', { date })}</p>
          {i18n.language.startsWith('ar') && <p className="mt-3 rounded-xl bg-sand-50 p-3 text-sm text-ink-soft">{t('legal.frenchOnly')}</p>}
        </div>
        <div className="space-y-8 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-sand-200/70 md:p-8">{children}</div>
        <LegalFooter />
      </main>
    </div>
  )
}

/** Liens vers les pages légales (pied de page) */
export function LegalFooter() {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-stone-500">
      <Link to="/mentions-legales" className="hover:text-ink">
        {t('legal.notice')}
      </Link>
      <Link to="/confidentialite" className="hover:text-ink">
        {t('legal.privacy')}
      </Link>
      <span>© {new Date().getFullYear()} RiadDesk</span>
    </div>
  )
}

const isEn = (lng: string) => lng.startsWith('en')

/** Mentions légales */
export function LegalNotice() {
  const { t, i18n } = useTranslation()
  const en = isEn(i18n.language)
  return (
    <Shell title={t('legal.notice')}>
      {en ? (
        <>
          <Section title="Publisher">
            <p>
              The RiadDesk website and application are published by <V k="company" /> (<V k="legalForm" />), registered office: <V k="address" />.
            </p>
            <ul>
              <li>
                Trade register: <V k="rc" />
              </li>
              <li>
                ICE: <V k="ice" /> · Tax ID: <V k="taxId" />
              </li>
              <li>
                Publication director: <V k="publisher" />
              </li>
              <li>
                Contact: <Mail /> · <V k="phone" />
              </li>
            </ul>
          </Section>
          <Section title="Hosting">
            <ul>
              <li>
                Website and application: <V k="webHost" />
              </li>
              <li>
                Data (database, files, accounts): <V k="dataHost" /> — <V k="dataRegion" />.
              </li>
            </ul>
          </Section>
          <Section title="Intellectual property">
            <p>
              The RiadDesk name, logo, interface, texts and visuals are protected. Any reproduction or use without written permission is forbidden. Content entered by users (riads, rooms, photos,
              guest data) remains their property.
            </p>
          </Section>
          <Section title="Liability">
            <p>
              RiadDesk is a management tool: each riad remains responsible for the information it enters, the prices it publishes and its relationships with its guests, staff and booking platforms.
              We do our best to keep the service available and accurate but cannot guarantee uninterrupted operation.
            </p>
          </Section>
          <Section title="Personal data">
            <p>
              The processing of personal data is described in our{' '}
              <Link to="/confidentialite" className="text-brand-600 underline">
                privacy policy
              </Link>
              . CNDP declaration (Law 09-08): <V k="cndp" />.
            </p>
          </Section>
          <Section title="Applicable law">
            <p>
              These terms are governed by Moroccan law. Any dispute falls under the jurisdiction of the courts of <V k="court" />, unless otherwise required by law.
            </p>
          </Section>
        </>
      ) : (
        <>
          <Section title="Éditeur">
            <p>
              Le site et l’application RiadDesk sont édités par <V k="company" /> (<V k="legalForm" />), dont le siège est situé : <V k="address" />.
            </p>
            <ul>
              <li>
                Registre du commerce : <V k="rc" />
              </li>
              <li>
                ICE : <V k="ice" /> · Identifiant fiscal : <V k="taxId" />
              </li>
              <li>
                Directeur de la publication : <V k="publisher" />
              </li>
              <li>
                Contact : <Mail /> · <V k="phone" />
              </li>
            </ul>
          </Section>
          <Section title="Hébergement">
            <ul>
              <li>
                Site et application : <V k="webHost" />
              </li>
              <li>
                Données (base de données, fichiers, comptes) : <V k="dataHost" /> — <V k="dataRegion" />.
              </li>
            </ul>
          </Section>
          <Section title="Propriété intellectuelle">
            <p>
              Le nom RiadDesk, son logo, son interface, ses textes et ses visuels sont protégés. Toute reproduction ou utilisation sans autorisation écrite est interdite. Les contenus saisis par les
              utilisateurs (riads, chambres, photos, données des voyageurs) restent leur propriété.
            </p>
          </Section>
          <Section title="Responsabilité">
            <p>
              RiadDesk est un outil de gestion : chaque riad reste responsable des informations qu’il saisit, des prix qu’il publie et de ses relations avec ses voyageurs, son équipe et les
              plateformes de réservation. Nous faisons le nécessaire pour que le service soit disponible et exact, sans pouvoir garantir un fonctionnement ininterrompu.
            </p>
          </Section>
          <Section title="Données personnelles">
            <p>
              Le traitement des données personnelles est décrit dans notre{' '}
              <Link to="/confidentialite" className="text-brand-600 underline">
                politique de confidentialité
              </Link>
              . Déclaration CNDP (loi 09-08) : <V k="cndp" />.
            </p>
          </Section>
          <Section title="Droit applicable">
            <p>
              Les présentes mentions sont soumises au droit marocain. Tout litige relève des tribunaux de <V k="court" />, sauf disposition légale contraire.
            </p>
          </Section>
        </>
      )}
    </Shell>
  )
}

/** Politique de confidentialité */
export function PrivacyPolicy() {
  const { t, i18n } = useTranslation()
  const en = isEn(i18n.language)
  return <Shell title={t('legal.privacy')}>{en ? <PrivacyEn /> : <PrivacyFr />}</Shell>
}

function PrivacyFr() {
  return (
    <>
      <Section title="1. Qui est responsable de vos données ?">
        <p>
          <V k="company" />, éditeur de RiadDesk (<V k="address" />), est responsable des données des comptes utilisateurs (gérants, collaborateurs) et du site RiadDesk.
        </p>
        <p>
          Pour les données que chaque riad enregistre sur ses voyageurs et son équipe, le riad est responsable du traitement et RiadDesk agit comme sous-traitant : nous traitons ces données
          uniquement pour fournir le service, sur instruction du riad.
        </p>
        <p>
          Contact pour toute question sur vos données : <Mail />.
        </p>
      </Section>

      <Section title="2. Quelles données traitons-nous ?">
        <ul>
          <li>
            <strong>Compte :</strong> prénom, nom, e-mail, mot de passe (enregistré chiffré, jamais lisible), langue, préférences de notification.
          </li>
          <li>
            <strong>Riad :</strong> nom, ville, coordonnées, chambres, tarifs, abonnement et justificatifs de paiement envoyés.
          </li>
          <li>
            <strong>Voyageurs</strong> (saisis par le riad ou reçus des plateformes) : nom, téléphone, e-mail, nationalité, numéro de pièce d’identité si le riad le renseigne, dates de séjour,
            montants, extras, demandes de services et avis.
          </li>
          <li>
            <strong>Équipe du riad :</strong> identité, coordonnées, CIN, numéro CNSS, contrat, horaires, congés et salaires (visibles uniquement par les personnes autorisées).
          </li>
          <li>
            <strong>Ménage et maintenance :</strong> prénom de la personne, photos, messages vocaux et commentaires liés aux chambres.
          </li>
          <li>
            <strong>Support :</strong> vos messages et pièces jointes.
          </li>
          <li>
            <strong>Technique :</strong> journaux de connexion et d’erreurs, abonnement aux notifications de votre navigateur.
          </li>
        </ul>
        <p>Nous ne vendons aucune donnée et n’utilisons aucun outil publicitaire ni de suivi.</p>
      </Section>

      <Section title="3. Pourquoi et sur quelle base ?">
        <ul>
          <li>Fournir le service (planning, réservations, ménage, caisse, factures, rapports) : exécution du contrat.</li>
          <li>Établir les factures et respecter les obligations comptables et fiscales : obligation légale.</li>
          <li>Assurer la sécurité, prévenir les abus et répondre au support : intérêt légitime.</li>
          <li>Envoyer des notifications sur votre téléphone ou votre ordinateur : votre consentement, retirable à tout moment dans Paramètres → Notifications.</li>
        </ul>
      </Section>

      <Section title="4. Qui reçoit vos données ?">
        <p>Seules les personnes autorisées du riad (selon leur rôle) et nos prestataires techniques, liés par des engagements de confidentialité :</p>
        <ul>
          <li>
            <strong>
              <V k="dataHost" />
            </strong>{' '}
            : base de données, fichiers, comptes et fonctions serveur — <V k="dataRegion" />.
          </li>
          <li>
            <strong>Hébergeur du site :</strong> <V k="webHost" />.
          </li>
          <li>
            <strong>Services de notification</strong> de votre navigateur (Google, Apple, Mozilla) : ils transmettent les notifications, dont le contenu est chiffré.
          </li>
          <li>
            <strong>Google Fonts</strong> : chargement des polices d’écriture (votre adresse IP est transmise à Google).
          </li>
          <li>
            <strong>Zoho Books et Google Sheets</strong> : uniquement si le riad active ces connexions, pour y envoyer ses factures, dépenses ou réservations.
          </li>
          <li>
            <strong>WhatsApp</strong> : RiadDesk prépare des messages que vous envoyez vous-même ; aucun message n’est envoyé automatiquement.
          </li>
        </ul>
      </Section>

      <Section title="5. Transferts hors du Maroc">
        <p>
          Les données sont hébergées dans l’Union européenne (France). Ce transfert est encadré par la loi n° 09-08 et fait l’objet d’une déclaration auprès de la CNDP : <V k="cndp" />.
        </p>
      </Section>

      <Section title="6. Combien de temps ?">
        <ul>
          <li>Compte et données du riad : pendant l’abonnement, puis supprimés dans les 12 mois suivant la fermeture du compte (ou plus tôt sur demande).</li>
          <li>Factures et pièces comptables : 10 ans, comme l’exige la loi.</li>
          <li>Données des voyageurs et de l’équipe : tant que le riad les conserve dans son compte ; il peut les supprimer à tout moment.</li>
          <li>Journaux techniques : 90 jours au maximum.</li>
        </ul>
      </Section>

      <Section title="7. Sécurité">
        <ul>
          <li>Connexions chiffrées (HTTPS) et mots de passe enregistrés de manière irréversible.</li>
          <li>Accès limités par rôle, contrôlés par la base de données elle-même : un collaborateur ne voit que les modules qui lui sont ouverts.</li>
          <li>Liens publics (livret d’accueil, avis, application ménage) protégés par des codes secrets non devinables.</li>
          <li>Photos, messages vocaux et justificatifs stockés dans des espaces privés, accessibles par liens temporaires.</li>
        </ul>
      </Section>

      <Section title="8. Vos droits">
        <p>
          Conformément à la loi n° 09-08, vous disposez d’un droit d’accès, de rectification et d’opposition. Si vous résidez dans l’Union européenne, le RGPD vous donne aussi un droit à
          l’effacement, à la limitation et à la portabilité de vos données.
        </p>
        <p>
          Écrivez-nous à <Mail /> ; nous répondons sous 30 jours. Si vous êtes voyageur ou employé d’un riad, adressez-vous d’abord au riad concerné : nous l’aiderons à vous répondre. Vous pouvez
          aussi saisir la CNDP (www.cndp.ma) ou l’autorité de protection des données de votre pays.
        </p>
      </Section>

      <Section title="9. Cookies et stockage">
        <p>
          RiadDesk n’utilise aucun cookie publicitaire ni de mesure d’audience. Seul le stockage nécessaire au fonctionnement est utilisé : votre session de connexion, votre langue et quelques
          préférences d’affichage. Vous pouvez les consulter et les effacer depuis « Gérer les cookies » dans l’application.
        </p>
      </Section>

      <Section title="10. Modifications">
        <p>Nous pouvons faire évoluer cette politique ; la date de mise à jour figure en haut de la page. En cas de changement important, nous vous prévenons dans l’application.</p>
      </Section>
    </>
  )
}

function PrivacyEn() {
  return (
    <>
      <Section title="1. Who is responsible for your data?">
        <p>
          <V k="company" />, publisher of RiadDesk (<V k="address" />), is the controller for user account data (managers, team members) and for the RiadDesk website.
        </p>
        <p>
          For the data each riad records about its guests and staff, the riad is the controller and RiadDesk acts as a processor: we process that data only to provide the service, on the riad’s
          instructions.
        </p>
        <p>
          Contact for any question about your data: <Mail />.
        </p>
      </Section>

      <Section title="2. What data do we process?">
        <ul>
          <li>
            <strong>Account:</strong> first name, last name, email, password (stored encrypted, never readable), language, notification preferences.
          </li>
          <li>
            <strong>Riad:</strong> name, city, contact details, rooms, rates, subscription and payment receipts sent.
          </li>
          <li>
            <strong>Guests</strong> (entered by the riad or received from platforms): name, phone, email, nationality, ID number if the riad records it, stay dates, amounts, extras, service
            requests and reviews.
          </li>
          <li>
            <strong>Riad staff:</strong> identity, contact details, national ID, social security number, contract, schedules, leave and salaries (visible only to authorised people).
          </li>
          <li>
            <strong>Housekeeping and maintenance:</strong> first name, photos, voice messages and comments about rooms.
          </li>
          <li>
            <strong>Support:</strong> your messages and attachments.
          </li>
          <li>
            <strong>Technical:</strong> sign-in and error logs, your browser’s notification subscription.
          </li>
        </ul>
        <p>We sell no data and use no advertising or tracking tools.</p>
      </Section>

      <Section title="3. Why, and on what basis?">
        <ul>
          <li>Providing the service (planning, bookings, housekeeping, cash, invoices, reports): performance of the contract.</li>
          <li>Issuing invoices and meeting accounting and tax obligations: legal obligation.</li>
          <li>Security, abuse prevention and support: legitimate interest.</li>
          <li>Sending notifications to your phone or computer: your consent, which you can withdraw at any time in Settings → Notifications.</li>
        </ul>
      </Section>

      <Section title="4. Who receives your data?">
        <p>Only authorised people at the riad (according to their role) and our technical providers, bound by confidentiality commitments:</p>
        <ul>
          <li>
            <strong>
              <V k="dataHost" />
            </strong>
            : database, files, accounts and server functions — <V k="dataRegion" />.
          </li>
          <li>
            <strong>Website host:</strong> <V k="webHost" />.
          </li>
          <li>
            <strong>Your browser’s push services</strong> (Google, Apple, Mozilla): they deliver notifications, whose content is encrypted.
          </li>
          <li>
            <strong>Google Fonts</strong>: loading fonts (your IP address is sent to Google).
          </li>
          <li>
            <strong>Zoho Books and Google Sheets</strong>: only if the riad enables these connections, to send invoices, expenses or bookings.
          </li>
          <li>
            <strong>WhatsApp</strong>: RiadDesk prepares messages that you send yourself; no message is sent automatically.
          </li>
        </ul>
      </Section>

      <Section title="5. Transfers outside Morocco">
        <p>
          Data is hosted in the European Union (France). This transfer is governed by Moroccan Law 09-08 and declared to the CNDP: <V k="cndp" />.
        </p>
      </Section>

      <Section title="6. How long?">
        <ul>
          <li>Account and riad data: for the duration of the subscription, then deleted within 12 months of account closure (or sooner on request).</li>
          <li>Invoices and accounting records: 10 years, as required by law.</li>
          <li>Guest and staff data: as long as the riad keeps it in its account; it can delete it at any time.</li>
          <li>Technical logs: 90 days maximum.</li>
        </ul>
      </Section>

      <Section title="7. Security">
        <ul>
          <li>Encrypted connections (HTTPS) and irreversibly stored passwords.</li>
          <li>Role-based access enforced by the database itself: a team member only sees the modules opened to them.</li>
          <li>Public links (welcome guide, reviews, housekeeping app) protected by unguessable secret codes.</li>
          <li>Photos, voice messages and receipts kept in private storage, reachable through temporary links.</li>
        </ul>
      </Section>

      <Section title="8. Your rights">
        <p>
          Under Moroccan Law 09-08 you have the right to access, rectify and object. If you live in the European Union, the GDPR also gives you the right to erasure, restriction and data
          portability.
        </p>
        <p>
          Write to <Mail />; we reply within 30 days. If you are a guest or employee of a riad, please contact that riad first: we will help it answer you. You may also contact the CNDP
          (www.cndp.ma) or the data protection authority of your country.
        </p>
      </Section>

      <Section title="9. Cookies and storage">
        <p>
          RiadDesk uses no advertising or analytics cookies. Only storage needed for the service is used: your sign-in session, your language and a few display preferences. You can review and
          clear them from “Manage cookies” in the app.
        </p>
      </Section>

      <Section title="10. Changes">
        <p>We may update this policy; the update date appears at the top of the page. If there is a significant change, we will let you know in the app.</p>
      </Section>
    </>
  )
}
