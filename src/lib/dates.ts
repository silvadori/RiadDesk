import { format } from 'date-fns'
import { ar, enGB, fr } from 'date-fns/locale'

export const iso = (d: Date) => format(d, 'yyyy-MM-dd')
export const todayIso = () => iso(new Date())
const locales = { fr, ar, en: enGB }
export const dateLocale = (lng: string) => locales[lng as keyof typeof locales] ?? fr
export const mad = (n: number) => `${Math.round(n).toLocaleString('fr-FR')} MAD`
