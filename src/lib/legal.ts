/**
 * Informations légales de l'éditeur de RiadDesk.
 * À COMPLÉTER : chaque valeur vide s'affiche « [à compléter] » en surbrillance sur les pages
 * Mentions légales et Politique de confidentialité.
 */
export const LEGAL = {
  /** Nom commercial */
  brand: 'RiadDesk',
  /** Raison sociale (ex. « RiadDesk SARL AU ») ou nom de l'entrepreneur */
  company: '',
  /** Forme juridique et capital (ex. « SARL AU au capital de 10 000 MAD ») */
  legalForm: '',
  /** Adresse du siège */
  address: '',
  /** Registre du commerce (ville et numéro) */
  rc: '',
  /** Identifiant commun de l'entreprise */
  ice: '',
  /** Identifiant fiscal */
  taxId: '',
  /** Directeur de la publication */
  publisher: '',
  /** E-mail de contact (support et données personnelles) */
  email: 'support@riaddesk.ma',
  /** Téléphone / WhatsApp de contact */
  phone: '',
  /** Numéro de déclaration ou d'autorisation CNDP (loi 09-08) */
  cndp: '',
  /** Hébergeur du site (application web) : nom, adresse, site */
  webHost: '',
  /** Hébergeur des données */
  dataHost: 'Supabase Inc. (supabase.com)',
  /** Lieu d'hébergement des données */
  dataRegion: 'Union européenne — Amazon Web Services, région Paris (France)',
  /** Tribunal compétent */
  court: 'Marrakech',
  /** Date de dernière mise à jour des textes */
  updated: '2026-11-10',
}

export type LegalKey = keyof typeof LEGAL
