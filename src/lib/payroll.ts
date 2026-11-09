/**
 * Calculs RH (Code du travail marocain, version simplifiée — hors CNSS / AMO / IR, gérés par le comptable).
 * - Jours théoriques du mois = jours calendaires hors jour de repos hebdomadaire (les fériés y sont inclus).
 * - Salaire journalier = salaire de base net / jours théoriques du mois complet.
 * - Congé payé et congé spécial : payés (pas de panier). Maladie, injustifiée, sans solde, autre : retenue d'une journée.
 * - Férié tombant sur un jour travaillé et non couvert par une absence : travaillé, payé double (prime = 1 journée).
 * - Congés payés : 1,5 jour ouvrable acquis par mois de service (art. 231) ; les fériés et le repos ne sont pas décomptés.
 */
export type LeaveKind = 'paid' | 'special' | 'sick' | 'unjustified' | 'unpaid' | 'other'

export interface PayStaff {
  id: string
  hired_on: string
  contract_end: string | null
  rest_day: number
  monthly_salary_mad: number | null
  meal_allowance_mad: number
  meal_included: boolean
}

export interface PayLeave {
  staff_id: string
  kind: LeaveKind
  start_date: string
  end_date: string
}

export interface PayLine {
  theo: number
  cp: number
  abs: number
  absDetail: Partial<Record<LeaveKind, number>>
  worked: number
  holidaysWorked: number
  baseDue: number
  meals: number
  holidayBonus: number
  deduction: number
  adjustment: number
  net: number
}

export const PAID_KINDS: LeaveKind[] = ['paid', 'special']

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const r2 = (n: number) => Math.round(n * 100) / 100

function* days(fromIso: string, toIso: string) {
  const [y, m, d] = fromIso.split('-').map(Number)
  const cur = new Date(y, m - 1, d)
  const [y2, m2, d2] = toIso.split('-').map(Number)
  const end = new Date(y2, m2 - 1, d2)
  while (cur <= end) {
    yield new Date(cur)
    cur.setDate(cur.getDate() + 1)
  }
}

/** Ligne de paie d'un salarié pour un mois (month = 'YYYY-MM') */
export function payLine(s: PayStaff, leaves: PayLeave[], holidays: Set<string>, month: string, adjustment = 0): PayLine {
  const [y, m] = month.split('-').map(Number)
  const first = `${month}-01`
  const last = iso(new Date(y, m, 0))
  const mine = leaves.filter((l) => l.staff_id === s.id && l.end_date >= first && l.start_date <= last)
  const out: PayLine = { theo: 0, cp: 0, abs: 0, absDetail: {}, worked: 0, holidaysWorked: 0, baseDue: 0, meals: 0, holidayBonus: 0, deduction: 0, adjustment, net: 0 }
  let theoFull = 0

  for (const d of days(first, last)) {
    if (d.getDay() === s.rest_day) continue
    theoFull++
    const day = iso(d)
    if (day < s.hired_on || (s.contract_end && day > s.contract_end)) continue
    out.theo++
    const leave = mine.find((l) => l.start_date <= day && l.end_date >= day)
    if (holidays.has(day)) {
      if (!leave) {
        out.holidaysWorked++
        out.worked++
      }
      continue // un férié n'est jamais décompté comme congé ou absence
    }
    if (!leave) out.worked++
    else if (PAID_KINDS.includes(leave.kind)) out.cp++
    else {
      out.abs++
      out.absDetail[leave.kind] = (out.absDetail[leave.kind] ?? 0) + 1
    }
  }

  const base = Number(s.monthly_salary_mad ?? 0)
  const daily = theoFull ? base / theoFull : 0
  out.baseDue = r2(theoFull ? (base * out.theo) / theoFull : 0)
  out.meals = s.meal_included ? 0 : r2(out.worked * Number(s.meal_allowance_mad))
  out.holidayBonus = r2(out.holidaysWorked * daily)
  out.deduction = r2(out.abs * daily)
  out.net = r2(out.baseDue + out.meals + out.holidayBonus - out.deduction + adjustment)
  return out
}

/** Jours ouvrables d'une absence (hors jour de repos et fériés) */
export function leaveWorkingDays(l: { start_date: string; end_date: string }, restDay: number, holidays: Set<string>) {
  let n = 0
  for (const d of days(l.start_date, l.end_date)) if (d.getDay() !== restDay && !holidays.has(iso(d))) n++
  return n
}

/** Mois de service complets entre l'embauche et une date */
export function monthsOfService(hiredOn: string, untilIso: string) {
  const [y1, m1, d1] = hiredOn.split('-').map(Number)
  const [y2, m2, d2] = untilIso.split('-').map(Number)
  let months = (y2 - y1) * 12 + (m2 - m1)
  if (d2 < d1) months--
  return Math.max(0, months)
}

/** Solde de congés payés (jours ouvrables) */
export function cpBalance(s: PayStaff, leaves: PayLeave[], holidays: Set<string>, todayIso: string) {
  const until = s.contract_end && s.contract_end < todayIso ? s.contract_end : todayIso
  const accrued = monthsOfService(s.hired_on, until) * 1.5
  const taken = leaves
    .filter((l) => l.staff_id === s.id && l.kind === 'paid')
    .reduce((sum, l) => sum + leaveWorkingDays(l, s.rest_day, holidays), 0)
  return { accrued, taken, left: accrued - taken }
}
