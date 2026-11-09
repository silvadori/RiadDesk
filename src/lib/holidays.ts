/**
 * Jours fériés au Maroc. Les fêtes religieuses suivent le calendrier lunaire :
 * dates prévisionnelles, à ajuster après l'observation de la lune (bouton « modifier » dans la page RH).
 */
export interface Holiday {
  date: string
  name: string
  religious: boolean
}

const FIXED: [string, string][] = [
  ['01-01', 'Nouvel An'],
  ['01-11', "Manifeste de l'Indépendance"],
  ['01-14', 'Nouvel An amazigh (Yennayer)'],
  ['05-01', 'Fête du Travail'],
  ['07-30', 'Fête du Trône'],
  ['08-14', 'Allégeance Oued Ed-Dahab'],
  ['08-20', 'Révolution du Roi et du Peuple'],
  ['08-21', 'Fête de la Jeunesse'],
  ['10-31', "Fête de l'Unité"],
  ['11-06', 'Marche Verte'],
  ['11-18', "Fête de l'Indépendance"],
]

// Prévisions (± 1 jour selon l'observation de la lune)
const RELIGIOUS: Record<number, [string, string][]> = {
  2026: [
    ['03-20', 'Aïd al-Fitr'],
    ['03-21', 'Aïd al-Fitr (2e jour)'],
    ['05-27', 'Aïd al-Adha'],
    ['05-28', 'Aïd al-Adha (2e jour)'],
    ['06-16', 'Nouvel An de l’Hégire (1er Moharram)'],
    ['08-25', 'Aïd al-Mawlid'],
    ['08-26', 'Aïd al-Mawlid (2e jour)'],
  ],
  2027: [
    ['03-10', 'Aïd al-Fitr'],
    ['03-11', 'Aïd al-Fitr (2e jour)'],
    ['05-17', 'Aïd al-Adha'],
    ['05-18', 'Aïd al-Adha (2e jour)'],
    ['06-06', 'Nouvel An de l’Hégire (1er Moharram)'],
    ['08-15', 'Aïd al-Mawlid'],
    ['08-16', 'Aïd al-Mawlid (2e jour)'],
  ],
}

export function moroccanHolidays(year: number): Holiday[] {
  return [
    ...FIXED.map(([md, name]) => ({ date: `${year}-${md}`, name, religious: false })),
    ...(RELIGIOUS[year] ?? []).map(([md, name]) => ({ date: `${year}-${md}`, name, religious: true })),
  ].sort((a, b) => a.date.localeCompare(b.date))
}

export const HOLIDAY_YEARS = Object.keys(RELIGIOUS).map(Number)
