/** Planning de l'équipe : qui travaille quel jour, à quelle heure, et qui est en service maintenant */
import type { Staff, StaffLeave } from './types'

export type ShiftKind = 'day' | 'night' | 'normal'
export type Team = 'reception' | 'housekeeping' | 'kitchen' | 'maintenance' | 'other'
export const TEAMS: Team[] = ['reception', 'housekeeping', 'kitchen', 'maintenance', 'other']
export const SHIFTS: ShiftKind[] = ['day', 'night', 'normal']

/** Horaires proposés par défaut pour chaque type de shift */
export const SHIFT_DEFAULTS: Record<ShiftKind, [string, string]> = {
  day: ['08:00', '20:00'],
  night: ['20:00', '08:00'],
  normal: ['09:00', '17:00'],
}

export interface ShiftOverride {
  staff_id: string
  date: string
  off: boolean
  shift: ShiftKind | null
  shift_start: string | null
  shift_end: string | null
  note: string | null
}

export type DayPlan =
  | { kind: 'work'; shift: ShiftKind; start: string; end: string; changed: boolean; holiday: boolean; note?: string | null }
  | { kind: 'rest'; changed: boolean; note?: string | null }
  | { kind: 'leave'; leaveKind: StaffLeave['kind'] }
  | { kind: 'none' } // pas encore embauché / inactif

export const hhmm = (t: string | null | undefined) => (t ?? '').slice(0, 5)
const weekday = (iso: string) => new Date(`${iso}T12:00:00`).getDay()

export function dayPlan(s: Staff, date: string, leaves: StaffLeave[], overrides: ShiftOverride[], holidays: Set<string>): DayPlan {
  if (!s.active || s.hired_on > date) return { kind: 'none' }
  const leave = leaves.find((l) => l.staff_id === s.id && l.start_date <= date && l.end_date >= date)
  if (leave) return { kind: 'leave', leaveKind: leave.kind }
  const o = overrides.find((x) => x.staff_id === s.id && x.date === date)
  if (o) {
    if (o.off) return { kind: 'rest', changed: true, note: o.note }
    return { kind: 'work', shift: o.shift!, start: hhmm(o.shift_start), end: hhmm(o.shift_end), changed: true, holiday: holidays.has(date), note: o.note }
  }
  if (weekday(date) === s.rest_day) return { kind: 'rest', changed: false }
  return { kind: 'work', shift: s.shift, start: hhmm(s.shift_start), end: hhmm(s.shift_end), changed: false, holiday: holidays.has(date) }
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
/** Le shift passe minuit (ex. 20:00 → 08:00) */
export const crossesMidnight = (start: string, end: string) => minutes(end) <= minutes(start)

/** En service à l'instant `now` : shift du jour, ou shift de nuit commencé la veille */
export function onDutyNow(s: Staff, today: string, yesterday: string, nowHHMM: string, leaves: StaffLeave[], overrides: ShiftOverride[], holidays: Set<string>) {
  const n = minutes(nowHHMM)
  const p = dayPlan(s, today, leaves, overrides, holidays)
  if (p.kind === 'work') {
    const a = minutes(p.start)
    const b = minutes(p.end)
    if (crossesMidnight(p.start, p.end) ? n >= a : n >= a && n < b) return true
  }
  const y = dayPlan(s, yesterday, leaves, overrides, holidays)
  return y.kind === 'work' && crossesMidnight(y.start, y.end) && n < minutes(y.end)
}

/** Ordre d'affichage : réception (jour puis nuit), ménage, cuisine, maintenance, autres */
export function sortTeam(list: Staff[]) {
  const shiftOrder: Record<ShiftKind, number> = { day: 0, normal: 1, night: 2 }
  return [...list].sort(
    (a, b) =>
      TEAMS.indexOf(a.team) - TEAMS.indexOf(b.team) ||
      shiftOrder[a.shift] - shiftOrder[b.shift] ||
      (a.first_name ?? a.full_name).localeCompare(b.first_name ?? b.full_name),
  )
}
