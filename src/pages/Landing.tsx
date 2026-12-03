import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo, Wordmark } from '../components/Layout'
import { usePricing } from '../lib/billing'
import { supabase } from '../lib/supabase'

type Lang = 'fr' | 'en' | 'ar'

// ---------------------------------------------------------------------------
// Icônes (traits fins, style de la charte)
// ---------------------------------------------------------------------------
const ICONS = {
  eye: 'M2.06 12.35a1 1 0 010-.7 10.75 10.75 0 0119.88 0 1 1 0 010 .7 10.75 10.75 0 01-19.88 0M12 15a3 3 0 100-6 3 3 0 000 6z',
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2z',
  link: 'M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71',
  message: 'M7.9 20A9 9 0 104 16.1L2 22z',
  qr: 'M4 3h4a1 1 0 011 1v4a1 1 0 01-1 1H4a1 1 0 01-1-1V4a1 1 0 011-1zM16 3h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V4a1 1 0 011-1zM4 15h4a1 1 0 011 1v4a1 1 0 01-1 1H4a1 1 0 01-1-1v-4a1 1 0 011-1zM21 15h-3a2 2 0 00-2 2v4M21 21v.01M12 7v3a2 2 0 01-2 2H7M3 12h.01M12 3h.01M12 16v.01M16 12h1M21 12v.01M12 21v-1',
  grid: 'M4 3h6a1 1 0 011 1v6a1 1 0 01-1 1H4a1 1 0 01-1-1V4a1 1 0 011-1zM14 3h6a1 1 0 011 1v6a1 1 0 01-1 1h-6a1 1 0 01-1-1V4a1 1 0 011-1zM14 13h6a1 1 0 011 1v6a1 1 0 01-1 1h-6a1 1 0 01-1-1v-6a1 1 0 011-1zM4 13h6a1 1 0 011 1v6a1 1 0 01-1 1H4a1 1 0 01-1-1v-6a1 1 0 011-1z',
  key: 'M7.5 21a5.5 5.5 0 100-11 5.5 5.5 0 000 11zM11.4 11.6L21 2M15.5 7.5l3 3L22 7l-3-3',
  heart: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0016.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 002 8.5c0 2.3 1.5 4.05 3 5.5l7 7z',
  crown:
    'M11.56 3.27a.5.5 0 01.88 0l2.95 5.6a1 1 0 001.52.3l4.27-3.67a.5.5 0 01.8.52l-2.83 10.25a1 1 0 01-.96.73H5.81a1 1 0 01-.96-.73L2.02 6.02a.5.5 0 01.8-.52l4.27 3.67a1 1 0 001.52-.3zM5 21h14',
  wallet: 'M19 7V4a1 1 0 00-1-1H5a2 2 0 000 4h15a1 1 0 011 1v4h-3a2 2 0 000 4h3a1 1 0 001-1v-2a1 1 0 00-1-1M3 5v14a2 2 0 002 2h15a1 1 0 001-1v-4',
  globe: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 2a14.5 14.5 0 000 20 14.5 14.5 0 000-20M2 12h20',
  trending: 'M22 7l-8.5 8.5-5-5L2 17M16 7h6v6',
  chart: 'M3 3v18h18M18 17V9M13 17V5M8 17v-3',
  bell: 'M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 003.4 0',
  users: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75',
  sheet: 'M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zM3 9h18M3 15h18M9 9v12M15 9v12',
  help: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 16a4 4 0 100-8 4 4 0 000 8zM4.93 4.93l4.24 4.24M14.83 9.17l4.24-4.24M14.83 14.83l4.24 4.24M9.17 14.83l-4.24 4.24',
  check: 'M20 6L9 17l-5-5',
  arrowRight: 'M5 12h14M12 5l7 7-7 7',
  arrowDown: 'M12 5v14M19 12l-7 7-7-7',
  pin: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0116 0zM12 13a3 3 0 100-6 3 3 0 000 6z',
  bank: 'M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2l8 5H4z',
  phone: 'M7 2h10a2 2 0 012 2v16a2 2 0 01-2 2H7a2 2 0 01-2-2V4a2 2 0 012-2zM12 18h.01',
  monitor: 'M4 3h16a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2zM8 21h8M12 17v4',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  chevron: 'M6 9l6 6 6-6',
  question: 'M12 22a10 10 0 100-20 10 10 0 000 20zM9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01',
  book: 'M4 19.5A2.5 2.5 0 016.5 17H20V2H6.5A2.5 2.5 0 004 4.5v15zM4 19.5A2.5 2.5 0 006.5 22H20v-5M9 7h7M9 11h5',
  concierge: 'M3 19h18M5 19a7 7 0 0114 0M12 9V7M10 7h4M2 22h20',
  sparkle: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  star: 'M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
  wrench: 'M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z',
  box: 'M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8',
  report: 'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M8 18v-3M12 18v-6M16 18v-4',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10zM9 12l2 2 4-4',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  coins: 'M9 14a6 6 0 100-12 6 6 0 000 12zM15.5 9.6A6 6 0 1110.4 20M7.5 6.5h2.2a1.3 1.3 0 010 2.6H8.3a1.3 1.3 0 000 2.6h2.2M9 5.5v1M9 11.7v1',
  hotel: 'M6 2h12a2 2 0 012 2v18H4V4a2 2 0 012-2zM10 22v-6.57M14 15.43V22M15 16a5 5 0 00-6 0M8 7h.01M12 7h.01M16 7h.01M8 11h.01M12 11h.01M16 11h.01',
} as const
type IconName = keyof typeof ICONS

function Icon({ name, className = 'h-5 w-5' }: { name: IconName; className?: string }) {
  const flip = name === 'arrowRight' ? ' rtl:-scale-x-100' : ''
  return (
    <svg
      viewBox="0 0 24 24"
      className={className + flip}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={ICONS[name]} />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Textes
// ---------------------------------------------------------------------------
type Feature = { icon: IconName; title: string; text: string; pro?: boolean }
type Point = { icon: IconName; title: string; text: string }
type Demo = { icon: string; title: string; body: string; time: string }

const COPY = {
  fr: {
    nav: { features: 'Fonctionnalités', pricing: 'Tarifs', faq: 'Questions', login: 'Se connecter', start: 'Essayer Riadivo' },
    hero: {
      kicker: 'Le quotidien d’un riad, en mieux',
      title: 'Votre riad mérite une gestion ',
      titleAccent: 'sans mille onglets.',
      sub: 'Réservations, planning, voyageurs et équipe : le bon aperçu, au bon moment, pour accueillir l’esprit tranquille.',
      cta: 'Commencer gratuitement',
      cta2: 'Découvrir Riadivo',
      trust: ['15 jours de Pro offerts', 'Sans carte bancaire · Pensé pour les riads au Maroc'],
      floatTitle: 'Tout votre riad.',
      floatSub: 'Réuni au même endroit.',
      imageAlt: 'Patio paisible d’un riad marocain, aux zelliges et portes sculptées',
    },
    mock: {
      title: 'Planning',
      sub: 'Votre riad · Aujourd’hui',
      status: 'À jour',
      room: 'Chambre',
      toPrepare: 'À préparer',
      message: 'Un nouveau message voyageur',
    },
    channels: 'Vos canaux, à leur place',
    featuresKicker: 'Moins de dispersion, plus d’accueil',
    featuresTitle: 'Le riad tourne.',
    featuresAccent: 'Vous respirez.',
    featuresSub: 'Les petits détails font les grands séjours. Riadivo les rassemble pour que votre équipe garde le plaisir de bien recevoir.',
    overview: {
      label: 'Vue d’ensemble',
      title: 'Une seule vue.\nToute la maison.',
      text: 'Arrivées, départs et disponibilités se répondent enfin dans un planning simple à lire. Deux séjours sur la même nuit sont refusés automatiquement.',
      week: 'Semaine',
      days: 'Lun · Mar · Mer · Jeu',
    },
    features: [
      {
        icon: 'link',
        title: 'Booking.com & Expedia',
        text: 'Vos calendriers se mettent à jour entre Riadivo et les plateformes : une réservation bloque la chambre partout.',
        pro: true,
      },
      { icon: 'message', title: 'WhatsApp, naturellement', text: 'Confirmation, arrivée, rappel et avis : vos messages prêts en français, anglais ou arabe.' },
      {
        icon: 'qr',
        title: 'Le ménage par QR code',
        text: 'La femme de ménage prévue au planning scanne, commence, signale les problèmes. Le responsable valide chaque chambre.',
      },
      { icon: 'wallet', title: 'Caisse & factures', text: 'Espèces, TPE, dépenses avec justificatif, factures avec TVA et taxe de séjour.' },
      { icon: 'globe', title: 'Votre site de réservation', text: 'Votre propre site, sans commission. Les demandes arrivent dans votre planning.', pro: true },
      { icon: 'trending', title: 'Des tarifs bien ajustés', text: 'Week-end, dernière minute, saisons : vos prix suivent vos règles.', pro: true },
      { icon: 'chart', title: 'Comptabilité & Zoho Books', text: 'Rapprochement bancaire et CMI, factures et dépenses envoyées à Zoho Books.', pro: true },
      {
        icon: 'bell',
        title: 'Les nouvelles, sans attendre',
        text: 'Demandes, réclamations, chambres prêtes : alerte dans l’app, sur le bureau, même navigateur fermé.',
      },
      { icon: 'users', title: 'Équipe & RH', text: 'Shifts de jour et de nuit, repos, congés et paie marocaine calculée. Vous savez qui est en service.' },
      {
        icon: 'clock',
        title: 'Pointage anti-triche',
        text: 'Arrivée et départ par QR code, depuis le téléphone personnel de l’employé et au riad (GPS). Retards, absences et heures du mois calculés.',
      },
      {
        icon: 'sheet',
        title: 'Google Sheet synchronisé',
        text: 'Gardez votre feuille : ajouts, modifications et couleurs passent dans les deux sens.',
        pro: true,
      },
      {
        icon: 'book',
        title: 'Livret d’accueil numérique',
        text: 'Wi-Fi, horaires, accès avec itinéraire et bonnes adresses : un lien personnalisé envoyé sur WhatsApp, en 3 langues.',
      },
      {
        icon: 'concierge',
        title: 'Extras & services',
        text: 'Transfert, dîner, hammam, excursion : le voyageur réserve depuis le livret, le montant s’ajoute à sa facture.',
      },
      {
        icon: 'coins',
        title: 'Prix en euros ou en dirhams',
        text: 'Affichez votre catalogue d’extras en € pour vos voyageurs ; la comptabilité reste en MAD, convertie à votre taux.',
      },
      {
        icon: 'star',
        title: 'Avis clients',
        text: 'Après le départ, une note de 1 à 5 : les satisfaits vont sur Google et Booking, les déçus vous parlent d’abord.',
      },
      {
        icon: 'wrench',
        title: 'Maintenance & pannes',
        text: 'Pannes suivies de « à faire » à « réparé », artisans, chambre bloquée, entretien périodique et alertes au tableau de bord.',
      },
      {
        icon: 'message',
        title: 'Pannes signalées sur WhatsApp',
        text: 'Dès que la réception ou le ménage déclare une panne, le propriétaire reçoit un message WhatsApp avec la chambre et l’urgence.',
      },
      {
        icon: 'box',
        title: 'Stock & achats',
        text: 'Linge, produits d’accueil, ménage, petit-déjeuner : seuils d’alerte et liste de courses à envoyer sur WhatsApp.',
      },
      {
        icon: 'report',
        title: 'Rapport mensuel automatique',
        text: 'Le 1er du mois : occupation, chiffre d’affaires, prix moyen, RevPAR, dépenses et résultat, en PDF.',
      },
      {
        icon: 'shield',
        title: 'Comptes & rôles',
        text: 'Gérant, réception, comptable, gouvernante : chacun voit seulement ce qui le concerne, sans les salaires ni la caisse.',
      },
      {
        icon: 'phone',
        title: 'Application mobile',
        text: 'Une vraie appli sur votre téléphone : onglets en bas, plein écran et notifications, sans passer par un store.',
      },
      {
        icon: 'sparkle',
        title: 'Prise en main guidée',
        text: 'Un tutoriel accueille chaque nouvel utilisateur et ne montre que les modules de son rôle. Opérationnel en quelques minutes.',
      },
      { icon: 'help', title: 'Une aide toujours là', text: 'Guides pas à pas et support depuis l’app, en français et en arabe.' },
    ] as Feature[],
    demo: 'Parler à un hôtelier',
    seeDemo: 'Voir la démo',
    demoMsg: 'Bonjour, j’aimerais une démo de Riadivo pour mon riad.',
    modulesKicker: 'Dans le détail',
    modulesTitle: 'Chaque outil, ',
    modulesAccent: 'pensé pour le riad.',
    modules: [
      {
        key: 'planning',
        kicker: 'Planning & canaux',
        title: 'Zéro double réservation, zéro calendrier à recopier',
        text: 'Toutes vos chambres sur un seul planning. Les calendriers Booking.com et Expedia se mettent à jour avec Riadivo, et votre Google Sheet reste synchronisé dans les deux sens.',
        points: [
          'Deux séjours sur la même nuit refusés automatiquement',
          'Booking.com et Expedia reliés à chaque chambre (Pro)',
          'Google Sheet synchronisé : ajouts, modifications et couleurs',
          'Arrivées et départs du jour en tête du tableau de bord',
        ],
      },
      {
        key: 'site',
        kicker: 'Site & réservation directe',
        title: 'Votre propre site, vos propres marges',
        text: 'Un site de réservation à votre nom, avec vos chambres, vos photos et vos prix. Les demandes arrivent directement dans votre planning, et vous êtes prévenu immédiatement.',
        points: [
          '0 % de commission sur les réservations directes',
          'Prix calculés selon vos règles de pricing dynamique',
          'Demandes notifiées sur le bureau et le téléphone',
          'Disponible en français, anglais et arabe',
        ],
      },
      {
        key: 'hk',
        kicker: 'Ménage par QR code',
        title: 'Votre équipe de ménage, sans papier',
        text: 'La femme de ménage scanne le QR code, choisit son prénom (seules celles prévues au planning du jour apparaissent), commence la chambre et signale les problèmes en photo. Le responsable valide chaque chambre avec son code PIN.',
        points: [
          'Seules les femmes de ménage prévues aujourd’hui peuvent travailler',
          'Réclamations avec photo (fuite, casse, manquant…)',
          'Validation par le responsable avec PIN',
          'Suivi en direct : à faire, en cours, terminée, validée',
        ],
      },
      {
        key: 'money',
        kicker: 'Caisse & comptabilité',
        title: 'Votre argent, enfin au clair',
        text: 'Caisse, dépenses avec justificatif, factures avec TVA et taxe de séjour, rapprochement bancaire et Zoho Books : chaque dirham est suivi, du ticket au résultat du mois.',
        points: [
          'Caisse et dépenses avec photo du ticket',
          'Factures conformes envoyées à Zoho Books (Pro)',
          'Rapprochement bancaire et CMI',
          'Chiffre d’affaires, dépenses et résultat du mois',
        ],
      },
      {
        key: 'team',
        kicker: 'Équipe & planning des shifts',
        title: 'Qui travaille aujourd’hui ? La réponse en un coup d’œil',
        text: 'Réception de jour, réception de nuit, équipe de ménage : chaque employé a son shift, ses horaires et son jour de repos. Le planning de la semaine montre qui travaille, qui est en repos ou en congé, et qui est en service maintenant.',
        points: [
          'Shifts de jour, de nuit (qui passe minuit) ou horaires normaux',
          'Repos hebdomadaire, congés et jours fériés dans le même calendrier',
          'Échange ou repos ponctuel en un clic',
          'L’équipe du jour sur le tableau de bord, et paie marocaine calculée',
          'Pointage par QR code : retards et heures du mois calculés',
        ],
      },
    ],
    mocks: {
      site: 'Réserver',
      night: 'nuit',
      commission: '0 % commission',
      hkTitle: 'Ménage du jour',
      hkSub: '8 chambres · 3 en service',
      hkStart: 'Commencer la chambre',
      hkScan: 'Scanner pour commencer',
      hkPhotos: ['Avant', 'Après', 'Contrôle'],
      teamTitle: 'Planning de l’équipe',
      teamOnDuty: 'En service',
      teamRest: 'Repos',
      teamDays: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven'],
      teamRoles: ['Réception · jour', 'Réception · nuit', 'Ménage'],
      hkStates: ['Validée', 'Terminée', 'En cours', 'À faire'],
      revenue: 'Chiffre d’affaires',
      expenses: 'Dépenses',
      result: 'Résultat',
      zoho: 'Zoho Books synchronisé',
      payroll: 'Paie de novembre',
    },
    story: {
      kicker: 'Construit par des hôteliers',
      title: 'Né dans un riad ',
      accent: 'de Marrakech.',
      text: 'Riadivo a été conçu au quotidien avec le Riad Dar El Assafir, à Marrakech : son planning Google Sheet, son équipe de ménage, sa caisse et ses voyageurs. Chaque écran a été pensé pour de vraies arrivées et de vraies saisons, puis ouvert aux autres maisons.',
      points: ['Conçu avec un riad en activité', 'Support en français et en arabe, depuis le Maroc', 'Vos remarques deviennent les prochaines fonctionnalités'],
      cardKicker: 'Le riad pilote',
      cardName: 'Riad Dar El Assafir',
      cardFacts: ['Marrakech', '8 chambres', 'Planning Google Sheet synchronisé', 'Équipe de ménage sur QR code'],
    },
    app: {
      kicker: 'Application mobile',
      title: 'Votre riad, ',
      accent: 'dans votre poche.',
      text: 'Installez Riadivo sur votre téléphone en un geste, sans passer par un store. Le planning, les arrivées, les pannes et la caisse vous suivent partout, avec les notifications même téléphone verrouillé.',
      points: [
        'Comme une appli native : onglets en bas, plein écran, icône sur l’écran d’accueil',
        'Alertes maintenance et stock bas dès l’ouverture',
        'Chaque collaborateur avec son compte et ses accès',
      ],
      cta: 'Essayer sur mon téléphone',
      phoneTitle: 'Aujourd’hui',
      phoneAlerts: ['Fuite sous le lavabo · À faire', 'Imprimante réception · En cours', 'Serviettes de bain · Stock bas'],
      phoneStats: ['Arrivées', 'Départs', 'Occupation'],
      phoneDate: 'Mardi 10 novembre',
      phoneAlertsTitle: 'Alertes',
      phoneArrivalsTitle: 'Arrivées du jour',
      phoneGuests: [
        ['Sophie M.', 'Suite Martinet · 2 pers.'],
        ['Ahmed B.', 'App. Hirondelle · 4 pers.'],
      ],
      phoneTabs: ['Accueil', 'Planning', 'Pannes', 'Stock'],
    },
    madeHere: { title: 'Créé ici.', accent: 'Pour les riads d’ici.', meta: 'Maroc · 2026' },
    notif: {
      kicker: 'Une journée plus fluide',
      title: 'Les imprévus ',
      accent: 'restent à la porte.',
      sub: 'Une demande arrive, une réclamation tombe, une chambre est prête : chacun reçoit la bonne information, au bon moment, même navigateur fermé.',
      points: [
        { icon: 'bell', title: 'Dans l’app', text: 'Cloche, bandeau et petit son à chaque nouveauté.' },
        { icon: 'monitor', title: 'Sur le bureau', text: 'Une alerte macOS ou Windows, même dans une autre application.' },
        { icon: 'phone', title: 'Navigateur fermé', text: 'Grâce au Web Push, l’alerte arrive quand même. Un clic ouvre la bonne page.' },
        { icon: 'sliders', title: 'Vous choisissez', text: 'Activez seulement ce qui vous concerne.' },
      ] as Point[],
      demo: [
        { icon: '🛎️', title: 'Nouvelle demande de réservation', body: 'Sophie Martin · App. Hirondelle · 14/12 → 17/12', time: 'maintenant' },
        { icon: '⚠️', title: 'Réclamation : Fuite', body: 'Suite Martinet · Robinet de la douche — Fatima', time: 'il y a 2 min' },
        { icon: '🧹', title: 'Chambre terminée', body: 'Suite Bruant · par Khadija', time: 'il y a 8 min' },
      ] as Demo[],
    },
    stepsKicker: 'L’essentiel, simplement',
    stepsTitle: 'Votre riad. Votre rythme.',
    stepsSub: 'Trois moments pour être chez vous.',
    steps: [
      { icon: 'hotel', title: 'Créez votre riad', text: 'Ajoutez vos chambres, vos prix et vos habitudes d’accueil.' },
      { icon: 'link', title: 'Connectez vos canaux', text: 'Booking.com, Expedia ou votre Google Sheet : tout arrive dans un seul planning.' },
      { icon: 'key', title: 'Accueillez sereinement', text: 'Gardez les yeux sur vos voyageurs, pas sur vos onglets.' },
    ] as Point[],
    pricingKicker: 'Des tarifs sans détour',
    pricingTitle: 'À vous de choisir ',
    pricingAccent: 'le bon départ.',
    pricingSub: 'Chaque inscription démarre avec 15 jours de Pro offerts. Ensuite, restez en Gratuit ou passez au Pro.',
    monthly: 'Mensuel',
    yearly: 'Annuel',
    yearlyBadge: '2 mois offerts',
    perMonth: 'MAD / mois',
    perYear: 'MAD / an',
    free: { tag: 'Pour commencer', name: 'Gratuit', desc: 'Les essentiels pour mettre de l’ordre.', cta: 'Créer mon espace', note: 'Sans carte bancaire' },
    pro: {
      tag: 'Pour tout le quotidien',
      name: 'Pro',
      desc: 'Vos canaux connectés, plus de confort.',
      cta: 'Choisir Pro',
      badge: 'Le préféré des riads',
      equiv: '≈ {{n}} MAD / mois',
      note: '15 jours d’essai offerts à l’inscription',
      trial: '15 jours offerts',
    },
    freeFeatures: [
      'Jusqu’à {{n}} chambres',
      'Planning et réservations',
      'Messages WhatsApp FR / AR / EN',
      'Ménage par QR code',
      'Caisse, dépenses et factures',
      'Équipe : shifts jour / nuit, repos et paie',
      'Notifications, même navigateur fermé',
    ],
    proFeatures: [
      'Tout le pack Gratuit',
      'Chambres illimitées',
      'Connexions Booking.com et Expedia',
      'Site de réservation directe',
      'Pricing dynamique',
      'Zoho Books et rapprochement bancaire',
      'Synchronisation Google Sheets',
      'Accompagnement prioritaire',
    ],
    pricingQuestion: 'Une question sur votre formule ?',
    pricingQuestionLink: 'On vous répond ici',
    payKicker: 'Simple, comme chez vous',
    payTitle: 'Pensé pour ',
    payAccent: 'le Maroc.',
    paySub: 'Vos habitudes, votre monnaie, vos moyens de paiement : pas de carte bancaire, votre Pro est activé sous 24 h.',
    paySteps: ['Choisissez votre formule', 'Payez avec votre référence', 'Envoyez la photo du reçu', 'Pro activé sous 24 h'],
    pay: [
      { icon: 'bank', title: 'Virement bancaire', text: 'Depuis n’importe quelle banque marocaine, avec votre référence Riadivo en motif.' },
      { icon: 'wallet', title: 'CashPlus', text: 'En agence ou depuis l’application CashPlus, avec votre référence.' },
    ] as Point[],
    faqKicker: 'Les réponses, sans détour',
    faqTitle: 'Vous vous demandez',
    faqAccent: 'peut-être…',
    faqSub: 'Et si votre question reste en suspens, nous sommes là pour en parler.',
    faq: [
      {
        q: 'Le pack Gratuit est-il vraiment gratuit ?',
        a: 'Oui, sans limite de durée et sans carte bancaire, jusqu’à {{n}} chambres. Vous passez au Pro seulement si vous en avez besoin.',
      },
      {
        q: 'Y a-t-il un essai gratuit du Pro ?',
        a: 'Oui. En cliquant sur « Essayer Riadivo », votre riad profite de toutes les fonctions Pro pendant 15 jours, sans carte bancaire. À la fin de l’essai, il repasse au pack Gratuit sans rien perdre ; vous passez au Pro seulement si vous le souhaitez.',
      },
      {
        q: 'Comment fonctionnent les connexions Booking.com et Expedia ?',
        a: 'Vous collez le lien de calendrier (iCal) de chaque chambre. Riadivo bloque les dates réservées et envoie vos disponibilités aux plateformes. Cette connexion fait partie du pack Pro.',
      },
      {
        q: 'Serai-je prévenu si je ne suis pas sur Riadivo ?',
        a: 'Oui. Autorisez les notifications une fois : les nouvelles demandes et réclamations s’affichent sur votre ordinateur, même onglet ou navigateur fermé (Chrome, Edge, Firefox).',
      },
      {
        q: 'Comment payer le Pro ?',
        a: 'Par virement bancaire ou par CashPlus. Votre espace vous donne le montant et une référence ; vous envoyez la photo du reçu et le Pro est activé sous 24 h.',
      },
      {
        q: 'Puis-je arrêter quand je veux ?',
        a: 'Oui. Sans engagement : si vous ne renouvelez pas, votre riad repasse au pack Gratuit et vos données restent disponibles.',
      },
      {
        q: 'Comment éviter que les employés pointent les uns pour les autres ?',
        a: 'Chaque employé lie son propre téléphone avec un lien d’activation à usage unique, puis pointe avec son code personnel. Vous pouvez aussi exiger d’être au riad (position GPS) et limiter à une arrivée et un départ par jour.',
      },
      {
        q: 'Mes données sont-elles protégées ?',
        a: 'Chaque riad ne voit que ses propres données. Les pièces d’identité et les photos sont privées et hébergées en Europe.',
      },
    ],
    finalKicker: 'Le prochain séjour commence ici',
    finalTitle: 'Votre prochain voyageur\narrive bientôt.',
    finalSub: 'Et votre journée peut commencer un peu plus légère.',
    finalCta2: 'Voir ce qui est inclus',
    footer: 'Fait avec attention, au Maroc.',
    footerHelp: 'Aide & questions',
    footerLogin: 'Connexion',
  },
  en: {
    nav: { features: 'Features', pricing: 'Pricing', faq: 'FAQ', login: 'Log in', start: 'Try Riadivo' },
    hero: {
      kicker: 'Riad life, made easier',
      title: 'Your riad deserves management ',
      titleAccent: 'without a thousand tabs.',
      sub: 'Bookings, planning, guests and team: the right overview at the right time, so you can welcome guests with peace of mind.',
      cta: 'Start for free',
      cta2: 'Discover Riadivo',
      trust: ['15 days of Pro for free', 'No credit card · Built for riads in Morocco'],
      floatTitle: 'Your whole riad.',
      floatSub: 'In one place.',
      imageAlt: 'Peaceful Moroccan riad courtyard with zellige tiles and carved doors',
    },
    mock: { title: 'Planning', sub: 'Your riad · Today', status: 'Up to date', room: 'Room', toPrepare: 'To prepare', message: 'A new guest message' },
    channels: 'Your channels, in their place',
    featuresKicker: 'Less scattering, more hospitality',
    featuresTitle: 'The riad runs.',
    featuresAccent: 'You breathe.',
    featuresSub: 'Small details make great stays. Riadivo brings them together so your team keeps the joy of hosting.',
    overview: {
      label: 'Overview',
      title: 'One view.\nThe whole house.',
      text: 'Arrivals, departures and availability finally line up in a planning that is easy to read. Two stays on the same night are rejected automatically.',
      week: 'Week',
      days: 'Mon · Tue · Wed · Thu',
    },
    features: [
      {
        icon: 'link',
        title: 'Booking.com & Expedia',
        text: 'Your calendars stay in sync between Riadivo and the platforms: a booking blocks the room everywhere.',
        pro: true,
      },
      { icon: 'message', title: 'WhatsApp, naturally', text: 'Confirmation, arrival, reminder and review: messages ready in French, English or Arabic.' },
      {
        icon: 'qr',
        title: 'Housekeeping by QR code',
        text: 'The housekeeper on today’s schedule scans, starts and reports issues. The supervisor approves each room.',
      },
      { icon: 'wallet', title: 'Cash desk & invoices', text: 'Cash, card, expenses with receipts, invoices with VAT and tourist tax.' },
      { icon: 'globe', title: 'Your booking website', text: 'Your own site, no commission. Requests land in your planning.', pro: true },
      { icon: 'trending', title: 'Well-tuned prices', text: 'Weekends, last minute, seasons: your prices follow your rules.', pro: true },
      { icon: 'chart', title: 'Accounting & Zoho Books', text: 'Bank and CMI reconciliation, invoices and expenses sent to Zoho Books.', pro: true },
      {
        icon: 'bell',
        title: 'News, without waiting',
        text: 'Requests, reports, rooms ready: alerts in the app, on your desktop, even with the browser closed.',
      },
      { icon: 'users', title: 'Team & HR', text: 'Day and night shifts, rest days, leave and Moroccan payroll. You always know who is on duty.' },
      {
        icon: 'clock',
        title: 'Cheat-proof time clock',
        text: 'Clock in and out by QR code, from the employee’s own phone and on site (GPS). Lateness, absences and monthly hours calculated.',
      },
      { icon: 'sheet', title: 'Synced Google Sheet', text: 'Keep your sheet: additions, changes and colours flow both ways.', pro: true },
      {
        icon: 'book',
        title: 'Digital welcome guide',
        text: 'Wi-Fi, check-in times, directions and local tips: a personal link sent on WhatsApp, in 3 languages.',
      },
      {
        icon: 'concierge',
        title: 'Extras & services',
        text: 'Transfer, dinner, hammam, day trip: guests book from the guide and the amount goes on their invoice.',
      },
      {
        icon: 'coins',
        title: 'Prices in euros or dirhams',
        text: 'Show your extras catalogue in € to your guests; accounting stays in MAD, converted at your rate.',
      },
      { icon: 'star', title: 'Guest reviews', text: 'After check-out, a 1–5 rating: happy guests go to Google and Booking, unhappy ones talk to you first.' },
      {
        icon: 'wrench',
        title: 'Maintenance & repairs',
        text: 'Issues tracked from “to do” to “fixed”, contractors, blocked rooms, scheduled upkeep and dashboard alerts.',
      },
      {
        icon: 'message',
        title: 'Breakdowns sent to WhatsApp',
        text: 'As soon as reception or housekeeping reports a breakdown, the owner gets a WhatsApp message with the room and urgency.',
      },
      { icon: 'box', title: 'Stock & purchases', text: 'Linen, amenities, cleaning, breakfast: alert thresholds and a shopping list to send on WhatsApp.' },
      { icon: 'report', title: 'Automatic monthly report', text: 'On the 1st: occupancy, revenue, average rate, RevPAR, expenses and result, as a PDF.' },
      {
        icon: 'shield',
        title: 'Accounts & roles',
        text: 'Manager, reception, accountant, head housekeeper: everyone sees only what concerns them, without salaries or cash.',
      },
      { icon: 'phone', title: 'Mobile app', text: 'A real app on your phone: bottom tabs, full screen and notifications, no app store needed.' },
      {
        icon: 'sparkle',
        title: 'Guided onboarding',
        text: 'A tutorial welcomes every new user and only shows the modules of their role. Up and running in minutes.',
      },
      { icon: 'help', title: 'Help, always there', text: 'Step-by-step guides and support from the app, in French and Arabic.' },
    ] as Feature[],
    demo: 'Talk to a hotelier',
    seeDemo: 'See the demo',
    demoMsg: 'Hello, I would like a Riadivo demo for my riad.',
    modulesKicker: 'In detail',
    modulesTitle: 'Every tool, ',
    modulesAccent: 'built for riads.',
    modules: [
      {
        key: 'planning',
        kicker: 'Planning & channels',
        title: 'No double bookings, no calendars to copy',
        text: 'All your rooms on one planning. Booking.com and Expedia calendars stay in sync with Riadivo, and your Google Sheet stays synced both ways.',
        points: [
          'Two stays on the same night rejected automatically',
          'Booking.com and Expedia linked to each room (Pro)',
          'Google Sheet synced: additions, changes and colours',
          'Today’s arrivals and departures at the top of the dashboard',
        ],
      },
      {
        key: 'site',
        kicker: 'Website & direct booking',
        title: 'Your own website, your own margins',
        text: 'A booking website in your name, with your rooms, photos and prices. Requests land straight in your planning and you are notified instantly.',
        points: [
          '0 % commission on direct bookings',
          'Prices follow your dynamic pricing rules',
          'Requests notified on desktop and phone',
          'Available in French, English and Arabic',
        ],
      },
      {
        key: 'hk',
        kicker: 'Housekeeping by QR code',
        title: 'Your housekeeping team, paper-free',
        text: 'The housekeeper scans the QR code, picks her name (only those scheduled today appear), starts the room and reports issues with a photo. The supervisor approves each room with a PIN.',
        points: [
          'Only housekeepers scheduled today can work',
          'Issue reports with photo (leak, breakage, missing…)',
          'Supervisor approval with PIN',
          'Live tracking: to do, in progress, done, approved',
        ],
      },
      {
        key: 'money',
        kicker: 'Cash & accounting',
        title: 'Your money, finally clear',
        text: 'Cash desk, expenses with receipts, invoices with VAT and tourist tax, bank reconciliation and Zoho Books: every dirham is tracked, from receipt to monthly result.',
        points: [
          'Cash and expenses with receipt photos',
          'Compliant invoices sent to Zoho Books (Pro)',
          'Bank and CMI reconciliation',
          'Monthly revenue, expenses and result',
        ],
      },
      {
        key: 'team',
        kicker: 'Team & shift schedule',
        title: 'Who is working today? See it at a glance',
        text: 'Day reception, night reception, housekeeping team: each employee has a shift, hours and a weekly rest day. The weekly schedule shows who works, who is off or on leave, and who is on duty right now.',
        points: [
          'Day, night (past midnight) or regular-hours shifts',
          'Weekly rest, leave and public holidays in one calendar',
          'One-off swap or rest day in one click',
          'Today’s team on the dashboard, plus Moroccan payroll',
          'QR time clock: lateness and monthly hours calculated',
        ],
      },
    ],
    mocks: {
      site: 'Book',
      night: 'night',
      commission: '0 % commission',
      hkTitle: 'Today’s housekeeping',
      hkSub: '8 rooms · 3 on duty',
      hkStart: 'Start the room',
      hkScan: 'Scan to start',
      hkPhotos: ['Before', 'After', 'Check'],
      teamTitle: 'Team schedule',
      teamOnDuty: 'On duty',
      teamRest: 'Rest',
      teamDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      teamRoles: ['Reception · day', 'Reception · night', 'Housekeeping'],
      hkStates: ['Approved', 'Done', 'In progress', 'To do'],
      revenue: 'Revenue',
      expenses: 'Expenses',
      result: 'Result',
      zoho: 'Zoho Books synced',
      payroll: 'November payroll',
    },
    story: {
      kicker: 'Built by hoteliers',
      title: 'Born in a riad ',
      accent: 'in Marrakech.',
      text: 'Riadivo was built day after day with Riad Dar El Assafir in Marrakech: its Google Sheet planning, its housekeeping team, its cash desk and its guests. Every screen was designed for real arrivals and real seasons, then opened to other houses.',
      points: ['Built with a working riad', 'Support in French and Arabic, from Morocco', 'Your feedback becomes the next features'],
      cardKicker: 'The pilot riad',
      cardName: 'Riad Dar El Assafir',
      cardFacts: ['Marrakech', '8 rooms', 'Google Sheet planning synced', 'Housekeeping team on QR code'],
    },
    app: {
      kicker: 'Mobile app',
      title: 'Your riad, ',
      accent: 'in your pocket.',
      text: 'Install Riadivo on your phone in one tap, no app store needed. Planning, arrivals, repairs and cash follow you everywhere, with notifications even when the phone is locked.',
      points: [
        'Feels native: bottom tabs, full screen, home-screen icon',
        'Maintenance and low-stock alerts as soon as you open it',
        'Every team member with their own account and access',
      ],
      cta: 'Try it on my phone',
      phoneTitle: 'Today',
      phoneAlerts: ['Leak under the sink · To do', 'Reception printer · In progress', 'Bath towels · Low stock'],
      phoneStats: ['Arrivals', 'Departures', 'Occupancy'],
      phoneDate: 'Tuesday 10 November',
      phoneAlertsTitle: 'Alerts',
      phoneArrivalsTitle: 'Today’s arrivals',
      phoneGuests: [
        ['Sophie M.', 'Suite Martinet · 2 guests'],
        ['Ahmed B.', 'App. Hirondelle · 4 guests'],
      ],
      phoneTabs: ['Home', 'Planning', 'Repairs', 'Stock'],
    },
    madeHere: { title: 'Made here.', accent: 'For riads from here.', meta: 'Morocco · 2026' },
    notif: {
      kicker: 'A smoother day',
      title: 'Surprises ',
      accent: 'stay at the door.',
      sub: 'A request arrives, an issue is reported, a room is ready: everyone gets the right information at the right time, even with the browser closed.',
      points: [
        { icon: 'bell', title: 'In the app', text: 'Bell, banner and a short chime for every update.' },
        { icon: 'monitor', title: 'On your desktop', text: 'A macOS or Windows alert, even in another app.' },
        { icon: 'phone', title: 'Browser closed', text: 'With Web Push, the alert still arrives. One click opens the right page.' },
        { icon: 'sliders', title: 'You decide', text: 'Turn on only what matters to you.' },
      ] as Point[],
      demo: [
        { icon: '🛎️', title: 'New booking request', body: 'Sophie Martin · App. Hirondelle · 14/12 → 17/12', time: 'now' },
        { icon: '⚠️', title: 'Report: Leak', body: 'Suite Martinet · Shower tap — Fatima', time: '2 min ago' },
        { icon: '🧹', title: 'Room finished', body: 'Suite Bruant · by Khadija', time: '8 min ago' },
      ] as Demo[],
    },
    stepsKicker: 'The essentials, simply',
    stepsTitle: 'Your riad. Your pace.',
    stepsSub: 'Three moments to feel at home.',
    steps: [
      { icon: 'hotel', title: 'Create your riad', text: 'Add your rooms, prices and hosting habits.' },
      { icon: 'link', title: 'Connect your channels', text: 'Booking.com, Expedia or your Google Sheet: everything lands in one planning.' },
      { icon: 'key', title: 'Host with ease', text: 'Keep your eyes on your guests, not on your tabs.' },
    ] as Point[],
    pricingKicker: 'Straightforward pricing',
    pricingTitle: 'Choose ',
    pricingAccent: 'the right start.',
    pricingSub: 'Every sign-up starts with 15 days of Pro for free. Then stay on Free or go Pro.',
    monthly: 'Monthly',
    yearly: 'Yearly',
    yearlyBadge: '2 months free',
    perMonth: 'MAD / month',
    perYear: 'MAD / year',
    free: { tag: 'To get started', name: 'Free', desc: 'The essentials to get organised.', cta: 'Create my space', note: 'No credit card' },
    pro: {
      tag: 'For every day',
      name: 'Pro',
      desc: 'Your channels connected, more comfort.',
      cta: 'Choose Pro',
      badge: 'Riads’ favourite',
      equiv: '≈ {{n}} MAD / month',
      note: '15-day free trial when you sign up',
      trial: '15 days free',
    },
    freeFeatures: [
      'Up to {{n}} rooms',
      'Planning and reservations',
      'WhatsApp messages FR / AR / EN',
      'Housekeeping by QR code',
      'Cash desk, expenses and invoices',
      'Team: day / night shifts, rest days and payroll',
      'Notifications, even with the browser closed',
    ],
    proFeatures: [
      'Everything in Free',
      'Unlimited rooms',
      'Booking.com and Expedia connections',
      'Direct booking website',
      'Dynamic pricing',
      'Zoho Books and bank reconciliation',
      'Google Sheets sync',
      'Priority support',
    ],
    pricingQuestion: 'A question about your plan?',
    pricingQuestionLink: 'We answer here',
    payKicker: 'Simple, like at home',
    payTitle: 'Built for ',
    payAccent: 'Morocco.',
    paySub: 'Your habits, your currency, your payment methods: no credit card, your Pro is activated within 24 h.',
    paySteps: ['Choose your plan', 'Pay with your reference', 'Send a photo of the receipt', 'Pro activated within 24 h'],
    pay: [
      { icon: 'bank', title: 'Bank transfer', text: 'From any Moroccan bank, with your Riadivo reference as the description.' },
      { icon: 'wallet', title: 'CashPlus', text: 'In a branch or from the CashPlus app, with your reference.' },
    ] as Point[],
    faqKicker: 'Straight answers',
    faqTitle: 'You may be',
    faqAccent: 'wondering…',
    faqSub: 'And if your question is still open, we are here to talk about it.',
    faq: [
      { q: 'Is the Free plan really free?', a: 'Yes, with no time limit and no credit card, up to {{n}} rooms. You only upgrade to Pro if you need it.' },
      {
        q: 'Is there a free Pro trial?',
        a: 'Yes. When you click “Try Riadivo”, your riad gets every Pro feature for 15 days, no credit card. When the trial ends it goes back to Free without losing anything; you only go Pro if you want to.',
      },
      {
        q: 'How do the Booking.com and Expedia connections work?',
        a: 'You paste each room’s calendar link (iCal). Riadivo blocks booked dates and sends your availability to the platforms. This connection is part of Pro.',
      },
      {
        q: 'Will I be alerted when I am not on Riadivo?',
        a: 'Yes. Allow notifications once: new requests and reports appear on your computer, even with the tab or browser closed (Chrome, Edge, Firefox).',
      },
      {
        q: 'How do I pay for Pro?',
        a: 'By bank transfer or CashPlus. Your account shows the amount and a reference; you send a photo of the receipt and Pro is activated within 24 h.',
      },
      { q: 'Can I stop anytime?', a: 'Yes. No commitment: if you don’t renew, your riad goes back to Free and your data stays available.' },
      {
        q: 'How do I stop staff clocking in for each other?',
        a: 'Each employee links their own phone with a single-use activation link, then clocks in with a personal code. You can also require being at the riad (GPS) and allow only one arrival and one departure per day.',
      },
      { q: 'Is my data protected?', a: 'Each riad only sees its own data. ID documents and photos are private and hosted in Europe.' },
    ],
    finalKicker: 'The next stay starts here',
    finalTitle: 'Your next guest\nis arriving soon.',
    finalSub: 'And your day can start a little lighter.',
    finalCta2: 'See what’s included',
    footer: 'Made with care, in Morocco.',
    footerHelp: 'Help & questions',
    footerLogin: 'Log in',
  },
  ar: {
    nav: { features: 'المزايا', pricing: 'الأسعار', faq: 'أسئلة', login: 'تسجيل الدخول', start: 'جرب Riadivo' },
    hero: {
      kicker: 'يوميات الرياض، بشكل أفضل',
      title: 'رياضك يستحق تسييرا ',
      titleAccent: 'بدون ألف تبويب.',
      sub: 'الحجوزات، التخطيط، الضيوف والفريق: النظرة الصحيحة في الوقت المناسب، لتستقبل ضيوفك براحة بال.',
      cta: 'ابدأ مجانا',
      cta2: 'اكتشف Riadivo',
      trust: ['15 يوما من Pro مجانا', 'بدون بطاقة · مصمم لرياضات المغرب'],
      floatTitle: 'رياضك كله.',
      floatSub: 'في مكان واحد.',
      imageAlt: 'فناء رياض مغربي هادئ بالزليج والأبواب المنقوشة',
    },
    mock: { title: 'التخطيط', sub: 'رياضك · اليوم', status: 'محدث', room: 'الغرفة', toPrepare: 'للتحضير', message: 'رسالة جديدة من ضيف' },
    channels: 'قنواتك، في مكانها',
    featuresKicker: 'تشتت أقل، ضيافة أكثر',
    featuresTitle: 'الرياض يشتغل.',
    featuresAccent: 'وأنت تتنفس.',
    featuresSub: 'التفاصيل الصغيرة تصنع الإقامات الكبيرة. Riadivo يجمعها ليحافظ فريقك على متعة الاستقبال.',
    overview: {
      label: 'نظرة شاملة',
      title: 'نظرة واحدة.\nالبيت كله.',
      text: 'الوصول والمغادرة والتوفر تتناسق أخيرا في تخطيط سهل القراءة. يرفض أي حجزين في نفس الليلة تلقائيا.',
      week: 'الأسبوع',
      days: 'الإثنين · الثلاثاء · الأربعاء · الخميس',
    },
    features: [
      { icon: 'link', title: 'Booking.com و Expedia', text: 'تقاويمك متزامنة بين Riadivo والمنصات: كل حجز يغلق الغرفة في كل مكان.', pro: true },
      { icon: 'message', title: 'واتساب، بكل بساطة', text: 'تأكيد، وصول، تذكير وتقييم: رسائل جاهزة بالعربية والفرنسية والإنجليزية.' },
      { icon: 'qr', title: 'التنظيف برمز QR', text: 'عاملة التنظيف المبرمجة اليوم تمسح الرمز، تبدأ وتبلغ عن المشاكل. المسؤول يصادق على كل غرفة.' },
      { icon: 'wallet', title: 'الصندوق والفواتير', text: 'نقدا، بالبطاقة، مصاريف مع الوصل، فواتير مع الضريبة وضريبة الإقامة.' },
      { icon: 'globe', title: 'موقع حجزك', text: 'موقعك الخاص بدون عمولة. الطلبات تصل إلى تخطيطك.', pro: true },
      { icon: 'trending', title: 'أسعار مضبوطة', text: 'نهاية الأسبوع، اللحظة الأخيرة، المواسم: أسعارك تتبع قواعدك.', pro: true },
      { icon: 'chart', title: 'المحاسبة و Zoho Books', text: 'مطابقة البنك و CMI، الفواتير والمصاريف ترسل إلى Zoho Books.', pro: true },
      { icon: 'bell', title: 'الأخبار، بدون انتظار', text: 'طلبات، شكايات، غرف جاهزة: تنبيه في التطبيق، على المكتب، وحتى والمتصفح مغلق.' },
      { icon: 'users', title: 'الفريق والموارد البشرية', text: 'نوبات النهار والليل، الراحة، العطل والأجور المغربية. تعرف دائما من في الخدمة.' },
      {
        icon: 'clock',
        title: 'تسجيل حضور ضد الغش',
        text: 'تسجيل الدخول والخروج برمز QR من الهاتف الشخصي للموظف وداخل الرياض (GPS). حساب التأخر والغياب وساعات الشهر.',
      },
      { icon: 'sheet', title: 'Google Sheet متزامن', text: 'احتفظ بورقتك: الإضافات والتعديلات والألوان تنتقل في الاتجاهين.', pro: true },
      { icon: 'book', title: 'دليل الترحيب الرقمي', text: 'الواي فاي، المواعيد، الطريق والعناوين الجيدة: رابط شخصي يرسل عبر واتساب بثلاث لغات.' },
      { icon: 'concierge', title: 'الخدمات الإضافية', text: 'نقل، عشاء، حمام، رحلة: الضيف يحجز من الدليل ويضاف المبلغ إلى فاتورته.' },
      { icon: 'coins', title: 'أسعار باليورو أو بالدرهم', text: 'اعرض كتالوج الخدمات باليورو لنزلائك، وتبقى المحاسبة بالدرهم محولة بسعرك.' },
      { icon: 'star', title: 'آراء الضيوف', text: 'بعد المغادرة، تقييم من 1 إلى 5: الراضون يتوجهون إلى Google و Booking، وغير الراضين يتحدثون إليك أولا.' },
      {
        icon: 'wrench',
        title: 'الصيانة والأعطال',
        text: 'أعطال متابعة من «للإنجاز» إلى «تم الإصلاح»، الحرفيون، غرفة مغلقة، صيانة دورية وتنبيهات في لوحة القيادة.',
      },
      { icon: 'message', title: 'الأعطال على واتساب', text: 'بمجرد تصريح الاستقبال أو التنظيف بعطل، يتوصل المالك برسالة واتساب بالغرفة ودرجة الاستعجال.' },
      { icon: 'box', title: 'المخزون والمشتريات', text: 'الأفرشة، منتجات الضيافة، التنظيف، الفطور: حدود التنبيه ولائحة مشتريات ترسل عبر واتساب.' },
      { icon: 'report', title: 'تقرير شهري تلقائي', text: 'في الأول من الشهر: نسبة الملء، المداخيل، متوسط الثمن، RevPAR، المصاريف والنتيجة بصيغة PDF.' },
      { icon: 'shield', title: 'الحسابات والأدوار', text: 'مسير، استقبال، محاسب، مسؤولة التنظيف: كل واحد يرى ما يخصه فقط، بدون الأجور ولا الصندوق.' },
      { icon: 'phone', title: 'تطبيق الهاتف', text: 'تطبيق حقيقي على هاتفك: تبويبات في الأسفل، شاشة كاملة وإشعارات، بدون متجر تطبيقات.' },
      { icon: 'sparkle', title: 'بداية موجهة', text: 'دليل تفاعلي يستقبل كل مستخدم جديد ويعرض فقط وحدات دوره. جاهز في دقائق.' },
      { icon: 'help', title: 'مساعدة دائما', text: 'أدلة خطوة بخطوة ودعم من التطبيق بالعربية والفرنسية.' },
    ] as Feature[],
    demo: 'تحدث مع صاحب رياض',
    seeDemo: 'شاهد العرض التجريبي',
    demoMsg: 'مرحبا، أود عرضا تجريبيا لـ Riadivo لرياضي.',
    modulesKicker: 'بالتفصيل',
    modulesTitle: 'كل أداة ',
    modulesAccent: 'مصممة للرياض.',
    modules: [
      {
        key: 'planning',
        kicker: 'التخطيط والقنوات',
        title: 'بدون حجز مزدوج وبدون نسخ التقاويم',
        text: 'كل غرفك في تخطيط واحد. تقاويم Booking.com و Expedia تتحدث مع Riadivo، وتبقى ورقة Google Sheet متزامنة في الاتجاهين.',
        points: [
          'رفض أي حجزين في نفس الليلة تلقائيا',
          'ربط Booking.com و Expedia بكل غرفة (Pro)',
          'Google Sheet متزامن: الإضافات والتعديلات والألوان',
          'وصول ومغادرة اليوم في أعلى لوحة القيادة',
        ],
      },
      {
        key: 'site',
        kicker: 'الموقع والحجز المباشر',
        title: 'موقعك الخاص، وأرباحك كاملة',
        text: 'موقع حجز باسمك مع غرفك وصورك وأسعارك. تصل الطلبات مباشرة إلى تخطيطك ويتم تنبيهك فورا.',
        points: [
          '0 % عمولة على الحجوزات المباشرة',
          'أسعار حسب قواعد التسعير الديناميكي',
          'تنبيه بالطلبات على الحاسوب والهاتف',
          'متوفر بالعربية والفرنسية والإنجليزية',
        ],
      },
      {
        key: 'hk',
        kicker: 'التنظيف برمز QR',
        title: 'فريق التنظيف بدون أوراق',
        text: 'تمسح عاملة التنظيف رمز QR، تختار اسمها (تظهر فقط المبرمجات اليوم)، تبدأ الغرفة وتبلغ عن المشاكل بصورة. يصادق المسؤول على كل غرفة برمزه السري.',
        points: [
          'فقط عاملات التنظيف المبرمجات اليوم يمكنهن العمل',
          'شكايات بصورة (تسرب، كسر، نقص…)',
          'مصادقة المسؤول برمز سري',
          'متابعة مباشرة: للقيام، جارية، منتهية، مصادق عليها',
        ],
      },
      {
        key: 'money',
        kicker: 'الصندوق والمحاسبة',
        title: 'مالك، بوضوح أخيرا',
        text: 'الصندوق، المصاريف مع الوصل، الفواتير مع الضريبة وضريبة الإقامة، مطابقة البنك و Zoho Books: كل درهم متتبع من الوصل إلى نتيجة الشهر.',
        points: ['الصندوق والمصاريف مع صورة الوصل', 'فواتير مطابقة ترسل إلى Zoho Books (Pro)', 'مطابقة البنك و CMI', 'رقم المعاملات والمصاريف ونتيجة الشهر'],
      },
      {
        key: 'team',
        kicker: 'الفريق وجدول النوبات',
        title: 'من يعمل اليوم؟ الجواب بنظرة واحدة',
        text: 'استقبال النهار، استقبال الليل، فريق التنظيف: لكل موظف نوبته وتوقيته ويوم راحته. يبين جدول الأسبوع من يعمل ومن في راحة أو عطلة ومن في الخدمة الآن.',
        points: [
          'نوبات النهار والليل (بعد منتصف الليل) أو توقيت عادي',
          'الراحة الأسبوعية والعطل والأعياد في تقويم واحد',
          'تبديل أو راحة استثنائية بنقرة',
          'فريق اليوم في لوحة القيادة، مع الأجور المغربية',
          'تسجيل الحضور برمز QR: حساب التأخر وساعات الشهر',
        ],
      },
    ],
    mocks: {
      site: 'احجز',
      night: 'ليلة',
      commission: '0 % عمولة',
      hkTitle: 'تنظيف اليوم',
      hkSub: '8 غرف · 3 في الخدمة',
      hkStart: 'بدء الغرفة',
      hkScan: 'امسح للبدء',
      hkPhotos: ['قبل', 'بعد', 'مراقبة'],
      teamTitle: 'جدول الفريق',
      teamOnDuty: 'في الخدمة',
      teamRest: 'راحة',
      teamDays: ['الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'],
      teamRoles: ['استقبال · نهار', 'استقبال · ليل', 'تنظيف'],
      hkStates: ['مصادق عليها', 'منتهية', 'جارية', 'للقيام'],
      revenue: 'رقم المعاملات',
      expenses: 'المصاريف',
      result: 'النتيجة',
      zoho: 'Zoho Books متزامن',
      payroll: 'أجور نونبر',
    },
    story: {
      kicker: 'بناه أصحاب رياضات',
      title: 'ولد في رياض ',
      accent: 'بمراكش.',
      text: 'صمم Riadivo يوما بعد يوم مع رياض دار العصافير بمراكش: تخطيطه على Google Sheet، فريق التنظيف، الصندوق والضيوف. كل شاشة صممت لوصول حقيقي ومواسم حقيقية، ثم فتحت لباقي الدور.',
      points: ['مصمم مع رياض يشتغل فعليا', 'دعم بالعربية والفرنسية من المغرب', 'ملاحظاتك تصبح المزايا القادمة'],
      cardKicker: 'الرياض النموذجي',
      cardName: 'Riad Dar El Assafir',
      cardFacts: ['مراكش', '8 غرف', 'تخطيط Google Sheet متزامن', 'فريق التنظيف برمز QR'],
    },
    app: {
      kicker: 'تطبيق الهاتف',
      title: 'رياضك، ',
      accent: 'في جيبك.',
      text: 'ثبت Riadivo على هاتفك بلمسة واحدة، بدون متجر تطبيقات. التخطيط والوصول والأعطال والصندوق ترافقك في كل مكان، مع الإشعارات حتى والهاتف مقفل.',
      points: [
        'مثل تطبيق أصلي: تبويبات في الأسفل، شاشة كاملة، أيقونة على الشاشة الرئيسية',
        'تنبيهات الصيانة والمخزون المنخفض عند الفتح',
        'لكل متعاون حسابه وصلاحياته',
      ],
      cta: 'جربه على هاتفي',
      phoneTitle: 'اليوم',
      phoneAlerts: ['تسرب تحت المغسلة · للإنجاز', 'طابعة الاستقبال · قيد الإنجاز', 'مناشف الحمام · مخزون منخفض'],
      phoneStats: ['الوصول', 'المغادرة', 'نسبة الملء'],
      phoneDate: 'الثلاثاء 10 نونبر',
      phoneAlertsTitle: 'تنبيهات',
      phoneArrivalsTitle: 'وصول اليوم',
      phoneGuests: [
        ['صوفي م.', 'جناح مارتيني · شخصان'],
        ['أحمد ب.', 'شقة هيروندال · 4 أشخاص'],
      ],
      phoneTabs: ['الرئيسية', 'التخطيط', 'الأعطال', 'المخزون'],
    },
    madeHere: { title: 'صنع هنا.', accent: 'لرياضات هنا.', meta: 'المغرب · 2026' },
    notif: {
      kicker: 'يوم أكثر سلاسة',
      title: 'المفاجآت ',
      accent: 'تبقى عند الباب.',
      sub: 'طلب يصل، شكاية تسجل، غرفة جاهزة: كل واحد يتلقى المعلومة الصحيحة في الوقت المناسب، حتى والمتصفح مغلق.',
      points: [
        { icon: 'bell', title: 'في التطبيق', text: 'جرس وشريط وصوت قصير مع كل جديد.' },
        { icon: 'monitor', title: 'على سطح المكتب', text: 'تنبيه macOS أو Windows حتى في تطبيق آخر.' },
        { icon: 'phone', title: 'المتصفح مغلق', text: 'بفضل Web Push يصل التنبيه رغم ذلك. نقرة تفتح الصفحة المعنية.' },
        { icon: 'sliders', title: 'أنت تختار', text: 'فعّل فقط ما يهمك.' },
      ] as Point[],
      demo: [
        { icon: '🛎️', title: 'طلب حجز جديد', body: 'Sophie Martin · App. Hirondelle · 14/12 ← 17/12', time: 'الآن' },
        { icon: '⚠️', title: 'شكاية: تسرب', body: 'Suite Martinet · صنبور الدوش — فاطمة', time: 'منذ دقيقتين' },
        { icon: '🧹', title: 'غرفة منتهية', body: 'Suite Bruant · خديجة', time: 'منذ 8 دقائق' },
      ] as Demo[],
    },
    stepsKicker: 'الأساسي، ببساطة',
    stepsTitle: 'رياضك. إيقاعك.',
    stepsSub: 'ثلاث لحظات لتكون في بيتك.',
    steps: [
      { icon: 'hotel', title: 'أنشئ رياضك', text: 'أضف غرفك وأسعارك وعادات الاستقبال.' },
      { icon: 'link', title: 'اربط قنواتك', text: 'Booking.com أو Expedia أو Google Sheet: كل شيء في تخطيط واحد.' },
      { icon: 'key', title: 'استقبل بهدوء', text: 'ركز على ضيوفك، لا على التبويبات.' },
    ] as Point[],
    pricingKicker: 'أسعار واضحة',
    pricingTitle: 'اختر ',
    pricingAccent: 'البداية المناسبة.',
    pricingSub: 'كل تسجيل يبدأ بـ 15 يوما من Pro مجانا. بعدها ابق في المجاني أو انتقل إلى Pro.',
    monthly: 'شهري',
    yearly: 'سنوي',
    yearlyBadge: 'شهران مجانا',
    perMonth: 'درهم / شهر',
    perYear: 'درهم / سنة',
    free: { tag: 'للبداية', name: 'مجاني', desc: 'الأساسيات لتنظيم عملك.', cta: 'إنشاء فضائي', note: 'بدون بطاقة بنكية' },
    pro: {
      tag: 'لكل يوم',
      name: 'Pro',
      desc: 'قنواتك مربوطة، راحة أكبر.',
      cta: 'اختيار Pro',
      badge: 'المفضل لدى الرياضات',
      equiv: '≈ {{n}} درهم / شهر',
      note: 'تجربة مجانية 15 يوما عند التسجيل',
      trial: '15 يوما مجانا',
    },
    freeFeatures: [
      'حتى {{n}} غرف',
      'التخطيط والحجوزات',
      'رسائل واتساب بثلاث لغات',
      'التنظيف برمز QR',
      'الصندوق والمصاريف والفواتير',
      'الفريق: نوبات النهار والليل، الراحة والأجور',
      'إشعارات حتى والمتصفح مغلق',
    ],
    proFeatures: [
      'كل ما في المجاني',
      'غرف غير محدودة',
      'ربط Booking.com و Expedia',
      'موقع حجز مباشر',
      'تسعير ديناميكي',
      'Zoho Books ومطابقة البنك',
      'مزامنة Google Sheets',
      'مرافقة ذات أولوية',
    ],
    pricingQuestion: 'سؤال حول باقتك؟',
    pricingQuestionLink: 'نجيبك هنا',
    payKicker: 'بسيط، كما في بيتك',
    payTitle: 'مصمم ',
    payAccent: 'للمغرب.',
    paySub: 'عاداتك، عملتك، وسائل أدائك: بدون بطاقة بنكية، يفعل Pro خلال 24 ساعة.',
    paySteps: ['اختر باقتك', 'ادفع بمرجعك', 'أرسل صورة الوصل', 'تفعيل Pro خلال 24 ساعة'],
    pay: [
      { icon: 'bank', title: 'تحويل بنكي', text: 'من أي بنك مغربي، مع مرجع Riadivo في البيان.' },
      { icon: 'wallet', title: 'CashPlus', text: 'في الوكالة أو من تطبيق CashPlus، مع مرجعك.' },
    ] as Point[],
    faqKicker: 'أجوبة واضحة',
    faqTitle: 'ربما',
    faqAccent: 'تتساءل…',
    faqSub: 'وإذا بقي سؤالك معلقا، نحن هنا للحديث عنه.',
    faq: [
      { q: 'هل الباقة المجانية مجانية فعلا؟', a: 'نعم، بدون مدة محددة وبدون بطاقة، حتى {{n}} غرف. تنتقل إلى Pro فقط عند الحاجة.' },
      {
        q: 'هل توجد تجربة مجانية لـ Pro؟',
        a: 'نعم. بالنقر على «جرب Riadivo» يستفيد رياضك من كل مزايا Pro لمدة 15 يوما بدون بطاقة بنكية. عند نهاية التجربة يعود إلى الباقة المجانية دون فقدان أي شيء؛ تنتقل إلى Pro فقط إن أردت.',
      },
      {
        q: 'كيف يعمل الربط مع Booking.com و Expedia؟',
        a: 'تلصق رابط تقويم (iCal) لكل غرفة. يغلق Riadivo التواريخ المحجوزة ويرسل توفرك إلى المنصات. هذا الربط ضمن باقة Pro.',
      },
      {
        q: 'هل سيتم تنبيهي إذا لم أكن على Riadivo؟',
        a: 'نعم. اسمح بالإشعارات مرة واحدة: تظهر الطلبات والشكايات الجديدة على حاسوبك حتى والتبويب أو المتصفح مغلق (Chrome و Edge و Firefox).',
      },
      { q: 'كيف أدفع Pro؟', a: 'بتحويل بنكي أو CashPlus. يعطيك فضاؤك المبلغ ومرجعا؛ ترسل صورة الوصل ويفعل Pro خلال 24 ساعة.' },
      { q: 'هل يمكنني التوقف متى شئت؟', a: 'نعم، بدون التزام: إذا لم تجدد يعود رياضك إلى الباقة المجانية وتبقى بياناتك متاحة.' },
      {
        q: 'كيف أمنع الموظفين من تسجيل الحضور مكان بعضهم؟',
        a: 'يربط كل موظف هاتفه الخاص برابط تفعيل يُستعمل مرة واحدة، ثم يسجل حضوره برمزه الشخصي. ويمكنك أيضًا اشتراط التواجد في الرياض (GPS) والسماح بدخول وخروج واحد فقط في اليوم.',
      },
      { q: 'هل بياناتي محمية؟', a: 'كل رياض يرى بياناته فقط. وثائق الهوية والصور خاصة ومستضافة في أوروبا.' },
    ],
    finalKicker: 'الإقامة القادمة تبدأ هنا',
    finalTitle: 'ضيفك القادم\nيصل قريبا.',
    finalSub: 'ويومك يمكن أن يبدأ أخف قليلا.',
    finalCta2: 'شاهد ما هو مشمول',
    footer: 'صنع بعناية، في المغرب.',
    footerHelp: 'مساعدة وأسئلة',
    footerLogin: 'تسجيل الدخول',
  },
}

type Copy = (typeof COPY)['fr']
const fill = (s: string, n: number) => s.replace('{{n}}', String(n))

// ---------------------------------------------------------------------------
// Éléments de la charte
// ---------------------------------------------------------------------------
function Kicker({ children, light = false }: { children: ReactNode; light?: boolean }) {
  return (
    <div className={`flex items-center gap-2.5 text-[11px] font-semibold tracking-[0.14em] uppercase ${light ? 'text-sand-200' : 'text-brand-600'}`}>
      <span className={`h-1.5 w-1.5 rounded-full ring-4 ${light ? 'bg-sand-200 ring-white/10' : 'bg-brand-500 ring-brand-100'}`} />
      {children}
    </div>
  )
}

const ROOMS = ['App. Hirondelle', 'Suite Martinet', 'Suite Bruant', 'Sup. Alouette']

function PlanningCard({ c }: { c: Copy }) {
  const bars = [
    { start: 0, len: 2, label: 'Sarah L.', cls: 'bg-ink text-sand-100' },
    { start: 1, len: 3, label: 'M. Benali', cls: 'bg-zellige-500 text-white' },
    { start: 2, len: 2, label: 'A. Martin', cls: 'bg-brand-500 text-white' },
    { start: 0, len: 2, label: c.mock.toPrepare, cls: 'bg-ochre-500 text-ink' },
  ]
  return (
    <div className="w-full rounded-2xl border border-sand-200 bg-white p-4 shadow-2xl shadow-ink/10">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink text-sand-100">
          <Icon name="hotel" className="h-4 w-4" />
        </span>
        <div className="flex-1">
          <div className="text-sm font-semibold text-ink">{c.mock.title}</div>
          <div className="text-[11px] text-stone-500">{c.mock.sub}</div>
        </div>
        <span className="flex items-center gap-1.5 rounded-md bg-sand-100 px-2 py-1 text-[11px] text-ink">
          <span className="h-1.5 w-1.5 rounded-full bg-zellige-500" />
          {c.mock.status}
        </span>
      </div>
      <div className="mt-4 grid grid-cols-[92px_repeat(5,1fr)] items-center gap-y-2 text-[10px] text-stone-500" dir="ltr">
        <span className="tracking-wider uppercase">{c.mock.room}</span>
        {[12, 13, 14, 15, 16].map((d) => (
          <span key={d} className="text-center">
            {d}
          </span>
        ))}
        {ROOMS.map((room, r) => {
          const b = bars[r]
          return (
            <div key={room} className="contents">
              <span className="truncate text-[11px] text-ink-soft">{room}</span>
              <div className="relative col-span-5 h-6 rounded bg-sand-50">
                <span
                  className={`absolute inset-y-0 flex items-center truncate rounded px-2 text-[10px] font-medium ${b.cls}`}
                  style={{ left: `${(b.start / 5) * 100}%`, width: `${(b.len / 5) * 100}%` }}
                >
                  {b.label}
                </span>
              </div>
            </div>
          )
        })}
      </div>
      <div className="mt-4 flex items-center gap-2 border-t border-sand-100 pt-3 text-[11px] text-stone-500">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-50 text-brand-600">
          <Icon name="message" className="h-3.5 w-3.5" />
        </span>
        {c.mock.message}
        <span className="ms-auto h-1.5 w-1.5 rounded-full bg-brand-500" />
      </div>
    </div>
  )
}

/** Contact du support (public) pour le bouton « Parler à un hôtelier » */
function useDemoLink(message: string) {
  const [contact, setContact] = useState<{ whatsapp?: string; email?: string } | null>(null)
  useEffect(() => {
    supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'support')
      .maybeSingle()
      .then(({ data }) => setContact((data?.value as { whatsapp?: string; email?: string }) ?? null))
  }, [])
  const wa = contact?.whatsapp?.replace(/\D/g, '')
  if (wa) return `https://wa.me/${wa}?text=${encodeURIComponent(message)}`
  if (contact?.email) return `mailto:${contact.email}?subject=${encodeURIComponent('Démo Riadivo')}&body=${encodeURIComponent(message)}`
  return null
}

function SiteMock({ c }: { c: Copy }) {
  return (
    <div className="mx-auto w-full max-w-sm overflow-hidden rounded-2xl border border-sand-200 bg-white shadow-2xl shadow-ink/10">
      <div className="relative h-40">
        <img src="/riad-courtyard.jpg" alt="" className="h-full w-full object-cover" loading="lazy" />
        <span className="absolute start-3 top-3 rounded-md bg-white/90 px-2 py-1 text-[11px] font-semibold text-zellige-700">{c.mocks.commission}</span>
      </div>
      <div className="space-y-3 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <div className="font-display text-lg font-medium text-ink">Suite Martinet</div>
          <div className="text-sm text-stone-500">
            <span className="font-display text-xl font-medium text-ink">900</span> MAD / {c.mocks.night}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs" dir="ltr">
          <div className="rounded-lg border border-sand-200 px-3 py-2">14/12/2026</div>
          <div className="rounded-lg border border-sand-200 px-3 py-2">17/12/2026</div>
        </div>
        <div className="rounded-lg bg-ink py-2.5 text-center text-sm font-medium text-sand-100">{c.mocks.site} · 2 700 MAD</div>
      </div>
    </div>
  )
}

/** Cadre de téléphone (style iPhone récent) : l'écran reçoit le contenu sous la barre d'état */
function IPhone({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`relative h-[580px] w-[284px] shrink-0 rounded-[3.2rem] bg-gradient-to-b from-[#5b5e63] via-[#2c2d30] to-[#4a4c50] p-[3px] shadow-2xl shadow-black/40 ${className}`}
    >
      {/* boutons latéraux */}
      <span className="absolute top-[104px] -left-[3px] h-7 w-[3px] rounded-s bg-[#3a3b3e]" />
      <span className="absolute top-[150px] -left-[3px] h-12 w-[3px] rounded-s bg-[#3a3b3e]" />
      <span className="absolute top-[210px] -left-[3px] h-12 w-[3px] rounded-s bg-[#3a3b3e]" />
      <span className="absolute top-[170px] -right-[3px] h-[72px] w-[3px] rounded-e bg-[#3a3b3e]" />
      <div className="h-full w-full rounded-[3rem] bg-black p-[9px]">
        <div className="relative isolate h-full w-full overflow-hidden rounded-[2.5rem] bg-sand-100 text-ink [clip-path:inset(0_round_2.5rem)]">
          {/* Dynamic Island */}
          <div className="absolute top-2.5 left-1/2 z-10 h-[26px] w-[92px] -translate-x-1/2 rounded-full bg-black" />
          {/* barre d'état */}
          <div className="flex items-center justify-between px-6 pt-3.5 text-[12px] font-semibold" dir="ltr">
            <span>9:41</span>
            <span className="flex items-center gap-1">
              <svg viewBox="0 0 18 12" className="h-[10px] w-[16px]" fill="currentColor">
                <rect x="0" y="8" width="3" height="4" rx="0.8" />
                <rect x="5" y="5.5" width="3" height="6.5" rx="0.8" />
                <rect x="10" y="3" width="3" height="9" rx="0.8" />
                <rect x="15" y="0" width="3" height="12" rx="0.8" />
              </svg>
              <svg viewBox="0 0 16 12" className="h-[10px] w-[14px]" fill="currentColor">
                <path d="M8 2.2c2.4 0 4.6.9 6.3 2.4l1.2-1.3A11 11 0 008 .4 11 11 0 00.5 3.3l1.2 1.3A9.3 9.3 0 018 2.2zm0 3.5c1.5 0 2.9.5 4 1.4l1.2-1.3A7.6 7.6 0 008 3.9a7.6 7.6 0 00-5.2 1.9L4 7.1a5.9 5.9 0 014-1.4zm0 3.4c.7 0 1.3.2 1.8.6L8 11.6 6.2 9.7c.5-.4 1.1-.6 1.8-.6z" />
              </svg>
              <span className="relative ms-0.5 h-[11px] w-[23px] rounded-[4px] border border-current/40 p-[1.5px]">
                <span className="block h-full w-[78%] rounded-[2px] bg-current" />
                <span className="absolute top-1/2 -right-[3px] h-[4px] w-[1.5px] -translate-y-1/2 rounded-r bg-current/40" />
              </span>
            </span>
          </div>
          {children}
        </div>
      </div>
    </div>
  )
}

/** QR code réel (lien vers Riadivo), généré dans la page */
function QrCard({ label }: { label: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    import('qrcode').then((q) =>
      q.toDataURL(`${window.location.origin}/`, { margin: 0, width: 220, color: { dark: '#2b3d35', light: '#ffffff' } }).then(setSrc),
    )
  }, [])
  return (
    <div className="w-[136px] rounded-2xl bg-white p-3 shadow-xl shadow-ink/15 ring-1 ring-sand-200">
      <div className="relative aspect-square w-full">
        {src && <img src={src} alt="" className="h-full w-full" />}
        <span className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg bg-white p-0.5">
          <img src="/icons/icon-192.png" alt="" className="h-full w-full rounded-md" />
        </span>
      </div>
      <div className="mt-2 flex items-center justify-center gap-1 text-[10px] font-semibold whitespace-nowrap text-ink">
        <Icon name="qr" className="h-3.5 w-3.5" />
        {label}
      </div>
    </div>
  )
}

function HousekeepingMock({ c }: { c: Copy }) {
  const rows = [
    ['App. Hirondelle', 0, 'bg-zellige-50 text-zellige-700'],
    ['Suite Martinet', 1, 'bg-sand-100 text-ink'],
    ['Suite Bruant', 2, 'bg-ochre-500/20 text-ink'],
    ['Sup. Alouette', 3, 'bg-brand-50 text-brand-600'],
  ] as const
  return (
    <div className="relative mx-auto w-fit pe-24 pb-6 sm:pe-28">
      <IPhone>
        <div className="px-4 pt-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-ink text-sand-100">
              <Icon name="qr" className="h-4 w-4" />
            </span>
            <div>
              <div className="font-display text-[15px] leading-tight font-semibold text-ink">{c.mocks.hkTitle}</div>
              <div className="text-[10px] text-stone-500">{c.mocks.hkSub}</div>
            </div>
          </div>
          <div className="mt-4 space-y-2">
            {rows.map(([room, state, cls]) => (
              <div key={room} className="flex items-center justify-between rounded-2xl bg-white px-3 py-3 text-xs shadow-sm">
                <span className="font-medium text-ink">{room}</span>
                <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${cls}`}>
                  {state === 0 && '✓ '}
                  {c.mocks.hkStates[state]}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {['bg-sand-200', 'bg-brand-100', 'bg-zellige-50'].map((bg, i) => (
              <div key={bg} className={`flex h-16 items-end rounded-xl p-1.5 ${bg}`}>
                <span className="rounded bg-white/80 px-1 text-[8px] font-medium text-ink">{c.mocks.hkPhotos[i]}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="absolute inset-x-0 bottom-0 rounded-b-[2.5rem] px-4 pt-2 pb-6">
          <div className="rounded-2xl bg-ink py-3 text-center text-[12px] font-semibold text-sand-100">{c.mocks.hkStart}</div>
          <div className="absolute bottom-1.5 left-1/2 h-[4px] w-[100px] -translate-x-1/2 rounded-full bg-ink/80" />
        </div>
      </IPhone>
      <div className="absolute end-0 bottom-0">
        <QrCard label={c.mocks.hkScan} />
      </div>
    </div>
  )
}

function TeamMock({ c }: { c: Copy }) {
  // 3 employés × 5 jours : ☀ jour, 🌙 nuit, 🕘 normal, null = repos
  const rows: { name: string; role: number; cells: (null | 'day' | 'night' | 'normal')[]; duty?: boolean }[] = [
    { name: 'Omar', role: 0, cells: ['day', 'day', 'day', 'day', null] },
    { name: 'Reda', role: 1, cells: ['night', null, 'night', 'night', 'night'], duty: true },
    { name: 'Fatima', role: 2, cells: ['normal', 'normal', 'normal', null, 'normal'] },
  ]
  const style = { day: 'bg-ochre-500/20 text-ink', night: 'bg-ink text-sand-100', normal: 'bg-zellige-50 text-zellige-700' }
  const label = { day: '☀ 08–20', night: '🌙 20–08', normal: '09–17' }
  return (
    <div className="mx-auto w-full max-w-md rounded-2xl border border-sand-200 bg-white p-4 shadow-2xl shadow-ink/10">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink text-sand-100">
          <Icon name="users" className="h-4 w-4" />
        </span>
        <div className="text-sm font-semibold text-ink">{c.mocks.teamTitle}</div>
      </div>
      <div className="grid grid-cols-[84px_repeat(5,1fr)] gap-1 text-[10px]">
        <span />
        {c.mocks.teamDays.map((d, i) => (
          <span key={d} className={`rounded py-1 text-center font-medium ${i === 0 ? 'bg-brand-50 text-brand-700' : 'text-stone-500'}`}>
            {d}
          </span>
        ))}
        {rows.map((r) => (
          <div key={r.name} className="contents">
            <div className="py-1">
              <div className="flex items-center gap-1 text-xs font-semibold text-ink">
                {r.duty && <span className="h-1.5 w-1.5 rounded-full bg-zellige-500" />}
                {r.name}
              </div>
              <div className="truncate text-[9px] text-stone-400">{c.mocks.teamRoles[r.role]}</div>
            </div>
            {r.cells.map((k, i) => (
              <span
                key={i}
                className={`flex items-center justify-center rounded-md py-2 text-center font-medium ${k ? style[k] : 'bg-sand-100 text-stone-500'}`}
                dir="ltr"
              >
                {k ? label[k] : c.mocks.teamRest}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-xl bg-zellige-50 px-3 py-2 text-xs text-zellige-700">
        <span className="h-2 w-2 rounded-full bg-zellige-500" />
        Reda · {c.mocks.teamOnDuty} · 20:00 → 08:00
      </div>
    </div>
  )
}

function FinanceMock({ c }: { c: Copy }) {
  const bars = [40, 55, 48, 70, 62, 85]
  return (
    <div className="mx-auto w-full max-w-sm space-y-3 rounded-2xl border border-sand-200 bg-white p-5 shadow-2xl shadow-ink/10">
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          [c.mocks.revenue, '86 400', 'text-ink'],
          [c.mocks.expenses, '21 750', 'text-brand-600'],
          [c.mocks.result, '64 650', 'text-zellige-700'],
        ].map(([label, value, cls]) => (
          <div key={label} className="rounded-xl bg-sand-50 px-2 py-3">
            <div className="text-[10px] tracking-wide text-stone-500 uppercase">{label}</div>
            <div className={`mt-1 font-display text-lg font-medium ${cls}`} dir="ltr">
              {value}
            </div>
            <div className="text-[10px] text-stone-400">MAD</div>
          </div>
        ))}
      </div>
      <div className="flex h-24 items-end gap-2 rounded-xl bg-sand-50 px-3 pt-3" dir="ltr">
        {bars.map((h, i) => (
          <div key={i} className={`flex-1 rounded-t-md ${i === bars.length - 1 ? 'bg-brand-500' : 'bg-ink/80'}`} style={{ height: `${h}%` }} />
        ))}
      </div>
      <div className="flex items-center gap-2 rounded-xl border border-sand-200 px-3 py-2 text-xs text-ink">
        <span className="h-2 w-2 rounded-full bg-zellige-500" />
        {c.mocks.zoho}
        <Icon name="check" className="ms-auto h-4 w-4 text-zellige-500" />
      </div>
      <div className="flex items-center gap-2 rounded-xl border border-sand-200 px-3 py-2 text-xs text-ink">
        <Icon name="users" className="h-4 w-4 text-stone-500" />
        {c.mocks.payroll}
        <span className="ms-auto font-semibold" dir="ltr">
          5 400 MAD
        </span>
      </div>
    </div>
  )
}

/** Carte du Maroc (contour simplifié, provinces du Sud incluses) avec Marrakech */
function MoroccoMap({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 137 155" className={className} aria-hidden>
      <path
        d="M95.6 3.1 L100.4 2.0 L100.8 5.0 L105.8 9.0 L112.6 8.5 L118.4 8.0 L121.0 9.5 L126.8 10.0 L130.2 13.5 L131.0 20.0 L131.5 28.0 L134.4 33.5 L135.2 40.0 L126.8 40.5 L119.3 43.5 L113.8 45.0 L114.7 51.5 L106.7 55.0 L100.0 61.0 L91.6 65.0 L82.3 67.0 L72.5 74.0 L72.5 88.0 L72.5 101.0 L57.1 101.0 L44.5 101.0 L44.5 126.5 L35.3 133.0 L36.1 147.7 L2.9 147.7 L2.1 153.3 L5.0 143.0 L9.2 134.0 L11.3 124.0 L19.3 114.0 L23.5 100.0 L31.9 92.0 L34.4 89.5 L37.0 82.0 L52.1 76.0 L59.6 67.0 L63.8 62.0 L64.7 57.0 L62.6 53.0 L63.3 46.0 L67.7 38.0 L73.9 28.5 L81.5 25.0 L87.9 20.7 L89.9 18.0 L93.7 9.0 L94.7 6.4 Z"
        fill="currentColor"
        fillOpacity="0.07"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
      {/* Marrakech */}
      <circle cx="78.1" cy="44.7" r="5" className="fill-brand-500" fillOpacity="0.18" />
      <circle cx="78.1" cy="44.7" r="2" className="fill-brand-500" />
    </svg>
  )
}

const ICON_TINTS = ['bg-sand-100 text-ink', 'bg-brand-50 text-brand-600', 'bg-zellige-50 text-zellige-700']
const num = (n: number) => String(n).padStart(2, '0')

// ---------------------------------------------------------------------------
export function Landing() {
  const { t, i18n } = useTranslation()
  const lang = (['fr', 'en', 'ar'].includes(i18n.language) ? i18n.language : 'fr') as Lang
  const c: Copy = COPY[lang]
  const pricing = usePricing()
  const [yearly, setYearly] = useState(false)
  const [openFaq, setOpenFaq] = useState<number | null>(0)
  const proPrice = yearly ? pricing.pro_yearly_mad : pricing.pro_monthly_mad
  const demoLink = useDemoLink(c.demoMsg)

  return (
    <div className="min-h-screen bg-sand-100 text-ink-soft">
      {/* Navigation */}
      <header className="sticky top-0 z-30 border-b border-sand-200/80 bg-sand-100/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-5 py-3.5">
          <Link to="/" className="flex items-center gap-2.5 text-ink">
            <Logo className="h-8 w-8" />
            <Wordmark className="text-lg" />
          </Link>
          <nav className="mx-auto hidden gap-8 text-sm md:flex">
            <a href="#features" className="font-semibold hover:text-brand-600">
              {c.nav.features}
            </a>
            <a href="#pricing" className="font-semibold hover:text-brand-600">
              {c.nav.pricing}
            </a>
            <a href="#faq" className="font-semibold hover:text-brand-600">
              {c.nav.faq}
            </a>
          </nav>
          <div className="ms-auto flex items-center gap-4 md:ms-0">
            <LanguageSwitcher />
            <Link to="/login" className="hidden text-sm font-semibold hover:text-brand-600 sm:block">
              {c.nav.login}
            </Link>
            <Link to="/signup?plan=free" className="btn-primary rounded-lg px-4 py-2.5">
              {c.nav.start}
              <Icon name="arrowRight" className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-14 pb-16 lg:grid-cols-[1fr_1.05fr] lg:pt-20">
        <div>
          <Kicker>{c.hero.kicker}</Kicker>
          <h1 className="mt-5 font-display text-5xl leading-[1.05] font-medium text-ink md:text-6xl">
            {c.hero.title}
            <span className="text-brand-500">{c.hero.titleAccent}</span>
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-stone-500">{c.hero.sub}</p>
          <div className="mt-8 flex flex-wrap items-center gap-6">
            <Link to="/signup?plan=free" className="btn-primary rounded-lg px-6 py-3.5 text-base">
              {c.hero.cta}
              <Icon name="arrowRight" className="h-4 w-4" />
            </Link>
            <Link
              to="/demo"
              className="btn rounded-lg border border-brand-600 bg-brand-600 px-5 py-3.5 text-base text-white hover:bg-brand-700"
            >
              <Icon name="eye" className="h-4 w-4" />
              {c.seeDemo}
            </Link>
            {demoLink && (
              <a
                href={demoLink}
                target="_blank"
                rel="noreferrer"
                className="btn rounded-lg border border-ink/20 bg-white px-5 py-3.5 text-base text-ink hover:bg-sand-50"
              >
                <Icon name="message" className="h-4 w-4 text-[#1f8f4e]" />
                {c.demo}
              </a>
            )}
            <a href="#features" className="inline-flex items-center gap-2 text-sm font-medium text-ink hover:text-brand-600">
              {c.hero.cta2}
              <Icon name="arrowDown" className="h-4 w-4" />
            </a>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-stone-500">
            <span className="flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sand-200 text-ink">
                <Icon name="check" className="h-3 w-3" />
              </span>
              {c.hero.trust[0]}
            </span>
            <span className="flex items-center gap-2">
              <span className="h-1 w-1 rounded-full bg-stone-400" />
              {c.hero.trust[1]}
            </span>
          </div>
        </div>

        <div className="relative pb-20 lg:pb-12">
          <div className="aspect-[4/3] overflow-hidden rounded-2xl rounded-se-[4rem] bg-sand-200 shadow-xl shadow-ink/10">
            <img src="/riad-courtyard.jpg" alt={c.hero.imageAlt} className="h-full w-full object-cover" width={1536} height={1024} fetchPriority="high" />
          </div>
          <div className="absolute start-0 top-12 hidden items-center gap-3 rounded-xl border border-sand-200 bg-sand-50/95 px-4 py-3 shadow-lg backdrop-blur sm:flex ltr:-translate-x-6 rtl:translate-x-6">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
              <Icon name="grid" className="h-4 w-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-ink">{c.hero.floatTitle}</div>
              <div className="text-[11px] text-stone-500">{c.hero.floatSub}</div>
            </div>
            <Icon name="arrowRight" className="ms-4 h-4 w-4 -rotate-45 text-brand-500" />
          </div>
          <div className="absolute end-0 bottom-0 w-[88%] sm:w-[68%] ltr:translate-x-4 rtl:-translate-x-4">
            <PlanningCard c={c} />
          </div>
        </div>
      </section>

      {/* Canaux */}
      <section className="mx-auto max-w-6xl px-5">
        <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-5 border-t border-sand-200 py-10 text-lg">
          <span className="text-base font-medium text-ink-soft">{c.channels}</span>
          <span className="text-xl font-bold text-[#003580]" dir="ltr">
            booking<span className="font-normal text-[#0a8bd0]">.com</span>
          </span>
          <span className="text-xl font-bold text-[#a8740b]">Expedia</span>
          <span className="flex items-center gap-1.5 font-semibold text-[#1f8f4e]">
            <Icon name="message" className="h-5 w-5" />
            WhatsApp
          </span>
          <span className="font-semibold text-[#c8312b]">Zoho Books</span>
          <span className="flex items-center gap-1.5 font-semibold text-[#1e7e45]">
            <Icon name="sheet" className="h-5 w-5" />
            Sheets
          </span>
        </div>
      </section>

      {/* Fonctionnalités */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20">
        <div className="grid items-end gap-6 lg:grid-cols-2">
          <div>
            <Kicker>{c.featuresKicker}</Kicker>
            <h2 className="mt-4 font-display text-4xl leading-tight font-medium text-ink md:text-5xl">
              {c.featuresTitle}
              <br />
              <span className="text-brand-500">{c.featuresAccent}</span>
            </h2>
          </div>
          <p className="max-w-md text-stone-500 lg:justify-self-end">{c.featuresSub}</p>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* Grande carte : planning */}
          <div className="relative flex flex-col overflow-hidden rounded-2xl bg-ink p-7 text-sand-100 sm:col-span-2 lg:row-span-2">
            <div className="flex items-start justify-between">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 text-sand-200">
                <Icon name="calendar" className="h-5 w-5" />
              </span>
              <span className="text-[10px] tracking-[0.14em] text-sand-300/80 uppercase">01 / {c.overview.label}</span>
            </div>
            <span className="pointer-events-none absolute end-6 top-10 font-display text-8xl font-light text-white/[0.06]">01</span>
            <h3 className="mt-10 font-display text-3xl leading-tight font-medium whitespace-pre-line">{c.overview.title}</h3>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-sand-200/80">{c.overview.text}</p>
            <div className="mt-auto pt-8">
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                <div className="flex justify-between text-[10px] tracking-wider text-sand-300/70 uppercase">
                  <span>{c.overview.week}</span>
                  <span>{c.overview.days}</span>
                </div>
                <div className="mt-4 space-y-3" dir="ltr">
                  {ROOMS.map((room, i) => (
                    <div key={room} className="flex items-center gap-3">
                      <span className="w-24 shrink-0 truncate text-[11px] text-sand-200/80">{room}</span>
                      <div className="flex flex-1 gap-1.5">
                        <span
                          className={`h-2 rounded-full ${['bg-brand-500', 'bg-zellige-500', 'bg-ochre-500', 'bg-brand-100'][i]}`}
                          style={{ width: `${[38, 52, 30, 45][i]}%` }}
                        />
                        <span
                          className={`h-2 rounded-full ${['bg-zellige-500', 'bg-brand-500', 'bg-zellige-500', 'bg-ochre-500'][i]}`}
                          style={{ width: `${[40, 25, 46, 30][i]}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {c.features.map((f, i) => (
            <div
              key={f.title}
              className="flex flex-col rounded-2xl border border-sand-200/80 bg-white p-6 transition motion-safe:hover:-translate-y-0.5 hover:shadow-lg hover:shadow-ink/5"
            >
              <div className="flex items-start justify-between">
                <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${ICON_TINTS[i % 3]}`}>
                  <Icon name={f.icon} className="h-5 w-5" />
                </span>
                <span className="flex items-center gap-2 text-[11px] text-stone-400">
                  {f.pro && <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-semibold text-sand-100">Pro</span>}
                  {num(i + 2)}
                </span>
              </div>
              <h3 className="mt-6 font-display text-lg leading-snug font-medium text-ink">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-stone-500">{f.text}</p>
            </div>
          ))}

          <div className="relative flex flex-col overflow-hidden rounded-2xl bg-sand-200/70 p-6">
            <MoroccoMap className="pointer-events-none absolute inset-y-4 end-4 h-[calc(100%-2rem)] w-auto text-ink" />
            <span className="relative flex h-10 w-10 items-center justify-center rounded-full border border-ink/15 bg-sand-200/60 text-ink">
              <Icon name="pin" className="h-5 w-5" />
            </span>
            <div className="relative mt-auto pt-10 font-display text-xl leading-snug font-medium text-ink">
              {c.madeHere.title}
              <br />
              <span className="text-brand-500">{c.madeHere.accent}</span>
            </div>
            <div className="relative mt-4 text-[10px] tracking-[0.14em] text-stone-500 uppercase">{c.madeHere.meta}</div>
          </div>
        </div>
      </section>

      {/* Application mobile installable */}
      <section className="mx-auto max-w-6xl px-5 pb-20">
        <div className="grid items-center gap-10 overflow-hidden rounded-3xl bg-ink p-8 text-sand-100 md:p-12 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <Kicker light>{c.app.kicker}</Kicker>
            <h2 className="mt-4 font-display text-4xl leading-tight font-medium md:text-5xl">
              {c.app.title}
              <span className="text-brand-100">{c.app.accent}</span>
            </h2>
            <p className="mt-5 max-w-lg leading-relaxed text-sand-200/85">{c.app.text}</p>
            <ul className="mt-6 space-y-3">
              {c.app.points.map((p) => (
                <li key={p} className="flex items-start gap-3 text-sm text-sand-100">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zellige-500 text-white">
                    <Icon name="check" className="h-3 w-3" />
                  </span>
                  {p}
                </li>
              ))}
            </ul>
            <Link to="/signup?plan=free" className="btn mt-8 rounded-lg bg-sand-100 px-6 py-3.5 text-base text-ink hover:bg-white">
              <Icon name="phone" className="h-4 w-4" />
              {c.app.cta}
            </Link>
          </div>
          {/* Téléphone (style iPhone) : aperçu du tableau de bord */}
          <div className="flex justify-center py-4" aria-hidden>
            <IPhone>
              <div className="px-4 pt-5">
                <div className="flex items-center gap-2.5">
                  <img src="/icons/icon-192.png" alt="" className="h-8 w-8 rounded-[10px]" />
                  <div>
                    <div className="font-display text-[15px] leading-tight font-semibold">{c.app.phoneTitle}</div>
                    <div className="text-[10px] text-stone-500">{c.app.phoneDate}</div>
                  </div>
                </div>
                <div className="mt-3.5 grid grid-cols-3 gap-1.5 text-center" dir="ltr">
                  {['4', '3', '82 %'].map((v, i) => (
                    <div key={i} className={`rounded-2xl px-1 py-2.5 ${i === 0 ? 'bg-ink text-sand-100' : 'bg-white'}`}>
                      <div className="font-display text-lg leading-none font-semibold">{v}</div>
                      <div className={`mt-1 text-[9px] ${i === 0 ? 'text-sand-200' : 'text-stone-500'}`}>{c.app.phoneStats[i]}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 rounded-2xl bg-white p-2.5">
                  <div className="mb-1 px-1 text-[9px] font-bold tracking-[0.1em] text-stone-500 uppercase">{c.app.phoneAlertsTitle}</div>
                  {c.app.phoneAlerts.map((a, i) => (
                    <div key={a} className="flex items-center gap-2 rounded-lg px-1 py-1.5 text-[11px]">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${['bg-red-500', 'bg-ochre-500', 'bg-brand-500'][i]}`} />
                      <span className="truncate">{a}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 rounded-2xl bg-white p-2.5">
                  <div className="mb-1 px-1 text-[9px] font-bold tracking-[0.1em] text-stone-500 uppercase">{c.app.phoneArrivalsTitle}</div>
                  {c.app.phoneGuests.map(([name, room], i) => (
                    <div key={name} className="flex items-center gap-2 px-1 py-1.5">
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white ${i ? 'bg-zellige-500' : 'bg-brand-500'}`}
                      >
                        {name[0]}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-medium">{name}</div>
                        <div className="truncate text-[9px] text-stone-500">{room}</div>
                      </div>
                      <span className="rounded-full bg-[#003580]/10 px-1.5 py-0.5 text-[8px] font-semibold text-[#003580]">Booking</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* barre d'onglets + indicateur d'accueil */}
              <div className="absolute inset-x-0 bottom-0 rounded-b-[2.5rem] border-t border-sand-200 bg-white px-3 pt-2 pb-5">
                <div className="flex justify-around">
                  {(['hotel', 'calendar', 'wrench', 'box'] as IconName[]).map((ic, i) => (
                    <div key={ic} className={`flex flex-col items-center gap-0.5 text-[8.5px] ${i === 0 ? 'text-ink' : 'text-stone-400'}`}>
                      <Icon name={ic} className="h-[18px] w-[18px]" />
                      {c.app.phoneTabs[i]}
                    </div>
                  ))}
                </div>
                <div className="absolute bottom-1.5 left-1/2 h-[4px] w-[100px] -translate-x-1/2 rounded-full bg-ink/80" />
              </div>
            </IPhone>
          </div>
        </div>
      </section>

      {/* Modules en détail : visuel et texte en alternance */}
      <section className="mx-auto max-w-6xl px-5 pb-10">
        <div className="max-w-2xl">
          <Kicker>{c.modulesKicker}</Kicker>
          <h2 className="mt-4 font-display text-4xl leading-tight font-medium text-ink md:text-5xl">
            {c.modulesTitle}
            <span className="text-brand-500">{c.modulesAccent}</span>
          </h2>
        </div>
        <div className="mt-14 space-y-20">
          {c.modules.map((m, i) => (
            <div key={m.key} className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
              <div className={`rounded-3xl bg-gradient-to-br from-sand-200/80 via-sand-100 to-brand-50 p-6 sm:p-10 ${i % 2 ? 'lg:order-2' : ''}`}>
                {m.key === 'planning' && <PlanningCard c={c} />}
                {m.key === 'site' && <SiteMock c={c} />}
                {m.key === 'hk' && <HousekeepingMock c={c} />}
                {m.key === 'money' && <FinanceMock c={c} />}
                {m.key === 'team' && <TeamMock c={c} />}
              </div>
              <div>
                <div className="text-[11px] font-semibold tracking-[0.14em] text-brand-600 uppercase">
                  {num(i + 1)} · {m.kicker}
                </div>
                <h3 className="mt-3 font-display text-3xl leading-tight font-medium text-ink">{m.title}</h3>
                <p className="mt-4 leading-relaxed text-stone-500">{m.text}</p>
                <ul className="mt-6 space-y-3">
                  {m.points.map((pt) => (
                    <li key={pt} className="flex gap-3 text-sm text-ink-soft">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zellige-50 text-zellige-700">
                        <Icon name="check" className="h-3 w-3" />
                      </span>
                      {pt}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Notifications */}
      <section className="border-y border-sand-200 bg-sand-50">
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 lg:grid-cols-[1fr_1.05fr]">
          <div>
            <Kicker>{c.notif.kicker}</Kicker>
            <h2 className="mt-4 font-display text-4xl leading-tight font-medium text-ink md:text-5xl">
              {c.notif.title}
              <span className="text-brand-500">{c.notif.accent}</span>
            </h2>
            <p className="mt-5 max-w-lg text-stone-500">{c.notif.sub}</p>
            <ul className="mt-8 space-y-5">
              {c.notif.points.map((p, i) => (
                <li key={p.title} className="flex gap-4">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${ICON_TINTS[(i + 1) % 3]}`}>
                    <Icon name={p.icon} className="h-5 w-5" />
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-ink">{p.title}</div>
                    <p className="mt-0.5 text-sm text-stone-500">{p.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* Aperçu : alertes du bureau */}
          <div className="relative rounded-3xl bg-gradient-to-br from-brand-500/15 via-sand-100 to-zellige-50 p-6 sm:p-8" aria-hidden>
            <div className="space-y-3">
              {c.notif.demo.map((d, i) => (
                <div
                  key={d.title}
                  className="flex gap-3 rounded-2xl bg-white/90 p-4 shadow-lg ring-1 ring-black/5 backdrop-blur"
                  style={{ transform: `translateX(${i * 14}px)`, opacity: 1 - i * 0.12 }}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-lg">{d.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[11px] font-semibold tracking-wide text-stone-400 uppercase">Riadivo</span>
                      <span className="ms-auto text-[11px] text-stone-400">{d.time}</span>
                    </div>
                    <div className="truncate text-sm font-semibold text-ink">{d.title}</div>
                    <div className="truncate text-xs text-stone-500">{d.body}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Étapes */}
      <section className="bg-ink text-sand-100">
        <div className="mx-auto max-w-6xl px-5 py-20 text-center">
          <div className="flex justify-center">
            <Kicker light>{c.stepsKicker}</Kicker>
          </div>
          <h2 className="mt-4 font-display text-4xl font-medium">{c.stepsTitle}</h2>
          <p className="mt-3 text-sand-200/70">{c.stepsSub}</p>
          <div className="relative mt-14 grid gap-10 md:grid-cols-3">
            <div className="absolute inset-x-[16%] top-6 hidden h-px bg-white/15 md:block" />
            {c.steps.map((s, i) => (
              <div key={s.title} className="relative flex flex-col items-center">
                <span className="relative flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-ink text-sand-200">
                  <Icon name={s.icon} className="h-5 w-5" />
                  {/* numéro collé à l'icône de l'étape */}
                  <span className="absolute -end-2 -top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-500 px-1 font-display text-[11px] font-medium text-white ring-4 ring-ink">
                    {num(i + 1)}
                  </span>
                </span>
                <div className="mt-5 font-display text-lg font-medium">{s.title}</div>
                <p className="mt-2 max-w-60 text-sm text-sand-200/70">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Histoire : construit par des hôteliers */}
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <Kicker>{c.story.kicker}</Kicker>
          <h2 className="mt-4 font-display text-4xl leading-tight font-medium text-ink md:text-5xl">
            {c.story.title}
            <span className="text-brand-500">{c.story.accent}</span>
          </h2>
          <p className="mt-5 max-w-xl leading-relaxed text-stone-500">{c.story.text}</p>
          <ul className="mt-6 space-y-3">
            {c.story.points.map((pt) => (
              <li key={pt} className="flex gap-3 text-sm text-ink-soft">
                <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                {pt}
              </li>
            ))}
          </ul>
          {demoLink && (
            <a
              href={demoLink}
              target="_blank"
              rel="noreferrer"
              className="mt-8 inline-flex items-center gap-2 text-sm font-medium text-ink hover:text-brand-600"
            >
              <Icon name="message" className="h-4 w-4 text-[#1f8f4e]" />
              {c.demo}
              <Icon name="arrowRight" className="h-4 w-4" />
            </a>
          )}
        </div>
        <div className="relative">
          <div className="aspect-[4/3] overflow-hidden rounded-2xl rounded-ss-[4rem] shadow-xl shadow-ink/10">
            <img src="/riad-courtyard.jpg" alt="" className="h-full w-full object-cover object-left" loading="lazy" />
          </div>
          <div className="absolute end-4 -bottom-8 w-64 rounded-2xl border border-sand-200 bg-white p-5 shadow-xl ltr:translate-x-2 rtl:-translate-x-2">
            <div className="text-[10px] font-semibold tracking-[0.14em] text-brand-600 uppercase">{c.story.cardKicker}</div>
            <div className="mt-1 font-display text-lg font-medium text-ink">{c.story.cardName}</div>
            <ul className="mt-3 space-y-1.5 text-xs text-ink-soft">
              {c.story.cardFacts.map((f) => (
                <li key={f} className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-zellige-500" />
                  {f}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Tarifs */}
      <section id="pricing" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20">
        <div className="text-center">
          <div className="flex justify-center">
            <Kicker>{c.pricingKicker}</Kicker>
          </div>
          <h2 className="mt-4 font-display text-4xl font-medium text-ink md:text-5xl">
            {c.pricingTitle}
            <span className="text-brand-500">{c.pricingAccent}</span>
          </h2>
          <p className="mt-3 text-stone-500">{c.pricingSub}</p>
          <div className="mt-7 inline-flex items-center rounded-lg border border-sand-200 bg-sand-50 p-1">
            <button onClick={() => setYearly(false)} className={`rounded-md px-5 py-2 text-sm ${!yearly ? 'bg-ink text-sand-100' : 'text-ink-soft'}`}>
              {c.monthly}
            </button>
            <button
              onClick={() => setYearly(true)}
              className={`flex items-center gap-2 rounded-md px-5 py-2 text-sm ${yearly ? 'bg-ink text-sand-100' : 'text-ink-soft'}`}
            >
              {c.yearly}
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${yearly ? 'bg-brand-500 text-white' : 'bg-brand-50 text-brand-600'}`}>
                {c.yearlyBadge}
              </span>
            </button>
          </div>
        </div>

        <div className="mx-auto mt-12 grid max-w-4xl gap-6 md:grid-cols-2">
          {/* Gratuit */}
          <div className="flex flex-col rounded-2xl border border-sand-200 bg-white p-8">
            <div className="flex items-start justify-between">
              <div className="text-[10px] font-semibold tracking-[0.14em] text-stone-500 uppercase">{c.free.tag}</div>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sand-100 text-ink">
                <Icon name="hotel" className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 font-display text-3xl font-medium text-ink">{c.free.name}</div>
            <p className="mt-1 text-sm text-stone-500">{c.free.desc}</p>
            <div className="mt-6 flex items-baseline gap-2 border-b border-sand-200 pb-6">
              <span className="font-display text-6xl font-light text-ink">0</span>
              <span className="text-sm text-stone-500">{yearly ? c.perYear : c.perMonth}</span>
            </div>
            <ul className="mt-6 flex-1 space-y-3 text-sm">
              {c.freeFeatures.map((f) => (
                <li key={f} className="flex gap-3">
                  <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-zellige-500" />
                  {fill(f, pricing.free_max_rooms)}
                </li>
              ))}
            </ul>
            <Link to="/signup?plan=free" className="btn mt-8 rounded-lg border border-sand-200 bg-sand-100 py-3.5 text-base text-ink hover:bg-sand-200">
              {c.free.cta}
              <Icon name="arrowRight" className="h-4 w-4" />
            </Link>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-stone-500">
              <Icon name="check" className="h-3.5 w-3.5" />
              {c.free.note}
            </p>
          </div>

          {/* Pro */}
          <div className="relative flex flex-col rounded-2xl bg-ink p-8 text-sand-100 shadow-2xl shadow-ink/20">
            <span className="absolute end-6 -top-3 flex items-center gap-1.5 rounded-md bg-brand-500 px-3 py-1.5 text-[11px] font-semibold text-white">
              <Icon name="heart" className="h-3.5 w-3.5" />
              {c.pro.badge}
            </span>
            <div className="flex items-start justify-between">
              <div className="text-[10px] font-semibold tracking-[0.14em] text-sand-300/80 uppercase">{c.pro.tag}</div>
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-sand-100 text-brand-500">
                <Icon name="crown" className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 font-display text-3xl font-medium">{c.pro.name}</div>
            <p className="mt-1 text-sm text-sand-200/70">{c.pro.desc}</p>
            <div className="mt-6 border-b border-white/15 pb-6">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-6xl font-light">{proPrice.toLocaleString('fr-FR')}</span>
                <span className="text-sm text-sand-200/70">{yearly ? c.perYear : c.perMonth}</span>
              </div>
              <div className="mt-1 flex h-5 items-center gap-2 text-xs text-brand-100">
                <span className="rounded bg-brand-500 px-1.5 py-0.5 font-semibold text-white">{c.pro.trial}</span>
                {yearly && fill(c.pro.equiv, Math.round(pricing.pro_yearly_mad / 12))}
              </div>
            </div>
            <ul className="mt-6 flex-1 space-y-3 text-sm">
              {c.proFeatures.map((f, i) => (
                <li key={f} className="flex gap-3">
                  <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-brand-100" />
                  <span className={i === 2 ? 'font-semibold' : ''}>{f}</span>
                </li>
              ))}
            </ul>
            <Link
              to={`/signup?plan=pro&billing=${yearly ? 'yearly' : 'monthly'}`}
              className="btn mt-8 rounded-lg border border-white/20 bg-white/[0.06] py-3.5 text-base text-sand-100 hover:bg-white/10"
            >
              {c.pro.cta}
              <Icon name="arrowRight" className="h-4 w-4" />
            </Link>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-sand-200/60">
              <Icon name="check" className="h-3.5 w-3.5" />
              {c.pro.note}
            </p>
          </div>
        </div>
        <p className="mt-10 flex flex-wrap items-center justify-center gap-2 text-sm text-stone-500">
          <Icon name="message" className="h-4 w-4 text-brand-500" />
          {c.pricingQuestion}
          <a href="#faq" className="inline-flex items-center gap-1 font-medium text-ink hover:text-brand-600">
            {c.pricingQuestionLink}
            <Icon name="arrowRight" className="h-3.5 w-3.5" />
          </a>
        </p>
      </section>

      {/* Paiement */}
      <section className="border-y border-sand-200 bg-sand-50">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <Kicker>{c.payKicker}</Kicker>
            <h2 className="mt-4 font-display text-4xl font-medium text-ink md:text-5xl">
              {c.payTitle}
              <span className="text-brand-500">{c.payAccent}</span>
            </h2>
            <p className="mt-4 max-w-md text-stone-500">{c.paySub}</p>
            <ol className="mt-7 space-y-3">
              {c.paySteps.map((s, i) => (
                <li key={s} className="flex items-center gap-3 text-sm">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-sand-300 text-[11px] text-stone-500">{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {c.pay.map((p, i) => (
              <div key={p.title} className="flex flex-col rounded-2xl border border-sand-200 bg-white p-6">
                <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${i ? 'bg-brand-50 text-brand-600' : 'bg-sand-100 text-ink'}`}>
                  <Icon name={p.icon} className="h-5 w-5" />
                </span>
                <div className="mt-5 font-display text-lg font-medium text-ink">{p.title}</div>
                <p className="mt-1.5 flex-1 text-sm text-stone-500">{p.text}</p>
                <Icon name="arrowRight" className="mt-5 h-4 w-4 self-end text-brand-500" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto grid max-w-6xl scroll-mt-20 gap-12 px-5 py-20 lg:grid-cols-[1fr_1.4fr]">
        <div>
          <Kicker>{c.faqKicker}</Kicker>
          <h2 className="mt-4 font-display text-4xl leading-tight font-medium text-ink md:text-5xl">
            {c.faqTitle}
            <br />
            <span className="text-brand-500">{c.faqAccent}</span>
          </h2>
          <p className="mt-4 max-w-sm text-stone-500">{c.faqSub}</p>
          <span className="mt-8 flex h-12 w-12 items-center justify-center rounded-full border border-brand-500/30 text-brand-500">
            <Icon name="question" className="h-5 w-5" />
          </span>
        </div>
        <div className="divide-y divide-sand-200 border-y border-sand-200">
          {c.faq.map((f, i) => (
            <div key={f.q}>
              <button
                className="flex w-full items-center gap-4 rounded-lg py-5 text-start text-base font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
              >
                <span className="flex-1">{f.q}</span>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition ${openFaq === i ? 'rotate-180 border-brand-500/40 bg-brand-50 text-brand-600' : 'border-sand-300 text-stone-500'}`}
                >
                  <Icon name="chevron" className="h-4 w-4" />
                </span>
              </button>
              {openFaq === i && <p className="pe-12 pb-6 text-base leading-relaxed text-ink-soft">{fill(f.a, pricing.free_max_rooms)}</p>}
            </div>
          ))}
        </div>
      </section>

      {/* Appel final */}
      <section className="mx-auto max-w-6xl px-5 pb-20">
        <div className="relative overflow-hidden rounded-2xl bg-brand-500 px-8 py-16 text-center text-white">
          <div className="pointer-events-none absolute -start-24 -top-24 h-72 w-72 rounded-full border border-white/15" />
          <div className="pointer-events-none absolute -start-12 -top-12 h-48 w-48 rounded-full border border-white/10" />
          <div className="pointer-events-none absolute -end-20 -bottom-28 h-80 w-80 rounded-full border border-white/15" />
          <div className="pointer-events-none absolute -end-8 -bottom-16 h-56 w-56 rounded-full border border-white/10" />
          <span className="pointer-events-none absolute end-8 top-1/2 hidden -translate-y-1/2 text-center text-[9px] leading-relaxed tracking-[0.3em] text-white/50 uppercase lg:block">
            Riad
            <br />
            Desk
            <br />·<br />
            Maroc
          </span>
          <span className="relative mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-white/30">
            <Icon name="hotel" className="h-5 w-5" />
          </span>
          <div className="relative mt-5 text-[10px] font-semibold tracking-[0.18em] text-white/70 uppercase">{c.finalKicker}</div>
          <h2 className="relative mt-3 font-display text-4xl leading-tight font-medium whitespace-pre-line md:text-5xl">{c.finalTitle}</h2>
          <p className="relative mx-auto mt-3 max-w-xl text-white/75">{c.finalSub}</p>
          <div className="relative mt-8 flex flex-wrap items-center justify-center gap-6">
            <Link to="/signup?plan=free" className="btn-primary rounded-lg px-6 py-3.5 text-base">
              {c.hero.cta}
              <Icon name="arrowRight" className="h-4 w-4" />
            </Link>
            {demoLink && (
              <a
                href={demoLink}
                target="_blank"
                rel="noreferrer"
                className="btn rounded-lg border border-white/40 px-5 py-3.5 text-base text-white hover:bg-white/10"
              >
                {c.demo}
              </a>
            )}
            <a href="#pricing" className="text-sm font-medium text-white/90 hover:text-white">
              {c.finalCta2}
            </a>
          </div>
        </div>
      </section>

      <footer className="border-t border-sand-200">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-6 px-5 py-8 text-sm text-stone-500">
          <Link to="/" className="flex items-center gap-2 text-ink">
            <Logo className="h-7 w-7" />
            <Wordmark />
          </Link>
          <span className="mx-auto text-xs">
            © {new Date().getFullYear()} Riadivo · {c.footer}
          </span>
          <div className="flex gap-5 text-xs">
            <a href="#faq" className="hover:text-ink">
              {c.footerHelp}
            </a>
            <Link to="/mentions-legales" className="hover:text-ink">
              {t('legal.notice')}
            </Link>
            <Link to="/confidentialite" className="hover:text-ink">
              {t('legal.privacy')}
            </Link>
            <Link to="/login" className="hover:text-ink">
              {c.footerLogin}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}
