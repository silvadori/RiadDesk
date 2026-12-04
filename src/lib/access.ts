/** Rôles des collaborateurs et accès par module (miroir des droits de la base : private.can) */

export const MODULES = [
  'planning',
  'bookings_create',
  'messages',
  'cash',
  'housekeeping',
  'maintenance',
  'stock',
  'accounting',
  'staff',
  'rooms',
  'services',
  'reviews',
  'pricing',
  'website',
  'stats',
] as const
export type Module = (typeof MODULES)[number]

export const JOBS = ['manager', 'reception', 'accountant', 'housekeeping', 'custom'] as const
export type Job = (typeof JOBS)[number]

/** Accès proposés pour chaque rôle (modifiables case par case) */
export const JOB_PRESETS: Record<Exclude<Job, 'custom'>, Module[]> = {
  manager: [...MODULES],
  reception: ['planning', 'bookings_create', 'messages', 'housekeeping', 'maintenance', 'services', 'reviews'],
  accountant: ['accounting', 'cash', 'stats'],
  housekeeping: ['housekeeping', 'maintenance', 'stock'],
}

export const JOB_ICON: Record<Job, string> = { manager: '🧑‍💼', reception: '🛎️', accountant: '📊', housekeeping: '🧹', custom: '⚙️' }

/** Module requis pour chaque page de l'application (absent = accessible à tous) */
export const PATH_MODULE: Record<string, Module> = {
  '/': 'planning',
  '/planning': 'planning',
  '/reservations': 'planning',
  '/attribution': 'planning',
  '/stdn': 'planning',
  '/messages': 'messages',
  '/guidebook': 'messages',
  '/cash': 'cash',
  '/housekeeping': 'housekeeping',
  '/maintenance': 'maintenance',
  '/stock': 'stock',
  '/accounting': 'accounting',
  '/staff': 'staff',
  '/rooms': 'rooms',
  '/services': 'services',
  '/reviews': 'reviews',
  '/pricing': 'pricing',
  '/website': 'website',
  '/stats': 'stats',
  '/reports': 'stats',
}

/** Ordre de préférence de la page d'accueil d'un collaborateur */
const HOME_ORDER = ['/', '/housekeeping', '/accounting', '/cash', '/maintenance', '/stock', '/messages', '/services', '/reviews', '/stats', '/staff', '/rooms', '/pricing', '/website']

export function homePath(can: (m: Module) => boolean) {
  return HOME_ORDER.find((p) => can(PATH_MODULE[p])) ?? '/support'
}

/** Rôle correspondant à une liste d'accès (« custom » si elle ne correspond à aucun) */
export function jobFor(perms: Module[]): Job {
  const key = [...perms].sort().join(',')
  const found = (Object.keys(JOB_PRESETS) as Exclude<Job, 'custom'>[]).find((j) => [...JOB_PRESETS[j]].sort().join(',') === key)
  return found ?? 'custom'
}
