import { addDays, format, parseISO, startOfWeek } from 'date-fns'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { dateLocale, todayIso } from '../lib/dates'
import { dayPlan, hhmm, onDutyNow, SHIFT_DEFAULTS, SHIFTS, sortTeam, type DayPlan, type ShiftKind, type ShiftOverride } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import type { Staff, StaffLeave } from '../lib/types'
import { Modal } from './Modal'

const SHIFT_STYLE: Record<ShiftKind, string> = {
  day: 'bg-ochre-500/20 text-ink ring-ochre-500/40',
  night: 'bg-ink text-sand-100 ring-ink',
  normal: 'bg-zellige-50 text-zellige-700 ring-zellige-500/30',
}
const SHIFT_ICON: Record<ShiftKind, string> = { day: '☀️', night: '🌙', normal: '🕘' }
const name = (s: Staff) => [s.first_name, s.last_name].filter(Boolean).join(' ') || s.full_name

/** Planning hebdomadaire de l'équipe : shifts, repos, congés, changements ponctuels */
export function TeamSchedule({ staff, leaves, holidays }: { staff: Staff[]; leaves: StaffLeave[]; holidays: Set<string> }) {
  const { t, i18n } = useTranslation()
  const locale = dateLocale(i18n.language)
  const today = todayIso()
  const [weekStart, setWeekStart] = useState(() => format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd'))
  const [overrides, setOverrides] = useState<ShiftOverride[]>([])
  const [edit, setEdit] = useState<{ s: Staff; date: string; plan: DayPlan } | null>(null)
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => format(addDays(parseISO(weekStart), i), 'yyyy-MM-dd')), [weekStart])
  const team = useMemo(() => sortTeam(staff.filter((s) => s.active)), [staff])

  const load = useCallback(async () => {
    if (!team.length) return setOverrides([])
    const from = format(addDays(parseISO(weekStart), -1), 'yyyy-MM-dd')
    const { data } = await supabase
      .from('staff_shift_overrides')
      .select('*')
      .in('staff_id', team.map((s) => s.id))
      .gte('date', from < today ? from : format(addDays(parseISO(today), -1), 'yyyy-MM-dd'))
      .lte('date', days[6] > today ? days[6] : today)
    setOverrides((data ?? []) as ShiftOverride[])
  }, [team, weekStart, days, today])

  useEffect(() => {
    load()
  }, [load])

  // en service maintenant
  const now = new Date()
  const nowHHMM = format(now, 'HH:mm')
  const yesterday = format(addDays(now, -1), 'yyyy-MM-dd')
  const onDuty = new Set(team.filter((s) => onDutyNow(s, today, yesterday, nowHHMM, leaves, overrides, holidays)).map((s) => s.id))

  if (!team.length) return <p className="card text-center text-sm text-stone-500">{t('shift.empty')}</p>

  return (
    <section className="card overflow-hidden p-0" id="planning-equipe">
      <div className="flex flex-wrap items-center gap-3 border-b border-sand-100 p-4">
        <div>
          <h2 className="font-display text-xl font-semibold">{t('shift.title')}</h2>
          <p className="text-xs text-stone-500">{t('shift.help')}</p>
        </div>
        <div className="ms-auto flex items-center gap-1">
          <button className="btn-ghost px-3 py-1.5" onClick={() => setWeekStart(format(addDays(parseISO(weekStart), -7), 'yyyy-MM-dd'))}>
            ‹
          </button>
          <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setWeekStart(format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd'))}>
            {t('shift.thisWeek')}
          </button>
          <button className="btn-ghost px-3 py-1.5" onClick={() => setWeekStart(format(addDays(parseISO(weekStart), 7), 'yyyy-MM-dd'))}>
            ›
          </button>
        </div>
      </div>

      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t('shift.title')}>
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="bg-sand-50 text-xs text-stone-500">
              <th className="w-48 px-4 py-2 text-start font-medium">{t('shift.employee')}</th>
              {days.map((d) => (
                <th key={d} className={`px-1 py-2 text-center font-medium ${d === today ? 'bg-brand-50 text-brand-700' : ''}`}>
                  <div className="capitalize">{format(parseISO(d), 'EEE', { locale })}</div>
                  <div className={`font-display text-base ${d === today ? 'font-semibold' : 'text-ink'}`}>{format(parseISO(d), 'd')}</div>
                  {holidays.has(d) && <div className="text-[10px] text-brand-600">{t('shift.holiday')}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {team.map((s, i) => {
              const newTeam = i === 0 || team[i - 1].team !== s.team
              return (
                <Fragment key={s.id}>
                  {newTeam && (
                    <tr className="border-t border-sand-100">
                      <td colSpan={8} className="bg-white px-4 pt-3 pb-1 text-[11px] font-semibold tracking-[0.12em] text-stone-400 uppercase">
                        {t(`shift.team_${s.team}`)}
                      </td>
                    </tr>
                  )}
                  <tr className="border-t border-sand-100/70">
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2 font-medium text-ink">
                        {onDuty.has(s.id) && <span className="h-2 w-2 shrink-0 rounded-full bg-zellige-500" title={t('shift.onDuty')} />}
                        {name(s)}
                      </div>
                      <div className="text-xs text-stone-500">
                        {SHIFT_ICON[s.shift]} {t(`shift.kind_${s.shift}`)} · {hhmm(s.shift_start)}–{hhmm(s.shift_end)}
                      </div>
                    </td>
                    {days.map((d) => {
                      const p = dayPlan(s, d, leaves, overrides, holidays)
                      return (
                        <td key={d} className={`px-1 py-1.5 text-center ${d === today ? 'bg-brand-50/50' : ''}`}>
                          {p.kind === 'none' ? (
                            <span className="text-stone-300">—</span>
                          ) : p.kind === 'leave' ? (
                            <span className="block rounded-lg bg-brand-50 px-1 py-2 text-[11px] font-medium text-brand-700">{t(`hr.${p.leaveKind}`)}</span>
                          ) : (
                            <button
                              onClick={() => setEdit({ s, date: d, plan: p })}
                              className={`block w-full rounded-lg px-1 py-2 text-[11px] font-medium ring-1 transition ring-inset hover:brightness-95 ${
                                p.kind === 'rest'
                                  ? 'bg-[repeating-linear-gradient(135deg,var(--color-sand-100),var(--color-sand-100)_6px,var(--color-sand-50)_6px,var(--color-sand-50)_12px)] text-stone-500 ring-sand-200'
                                  : SHIFT_STYLE[p.shift]
                              } ${p.changed ? 'outline-2 outline-offset-1 outline-brand-500/60 outline-dashed' : ''}`}
                            >
                              {p.kind === 'rest' ? (
                                t('shift.rest')
                              ) : (
                                <>
                                  <span className="me-0.5">{SHIFT_ICON[p.shift]}</span>
                                  {p.start}–{p.end}
                                </>
                              )}
                            </button>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-sand-100 px-4 py-2.5 text-xs text-stone-500">
        {SHIFTS.map((k) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className={`h-3 w-3 rounded ring-1 ring-inset ${SHIFT_STYLE[k]}`} /> {t(`shift.kind_${k}`)}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-sand-100 ring-1 ring-sand-200 ring-inset" /> {t('shift.rest')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-brand-50" /> {t('shift.leave')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-zellige-500" /> {t('shift.onDuty')}
        </span>
        <span className="ms-auto">{t('shift.clickHint')}</span>
      </div>

      {edit && <OverrideForm edit={edit} onClose={() => setEdit(null)} onSaved={() => (setEdit(null), load())} />}
    </section>
  )
}

/** Changer un jour : shift différent, repos, ou retour au planning habituel */
function OverrideForm({ edit, onClose, onSaved }: { edit: { s: Staff; date: string; plan: DayPlan }; onClose: () => void; onSaved: () => void }) {
  const { t, i18n } = useTranslation()
  const locale = dateLocale(i18n.language)
  const { s, date, plan } = edit
  const initialShift: ShiftKind = plan.kind === 'work' ? plan.shift : s.shift
  const [mode, setMode] = useState<'work' | 'rest'>(plan.kind === 'rest' ? 'rest' : 'work')
  const [shift, setShift] = useState<ShiftKind>(initialShift)
  const [start, setStart] = useState(plan.kind === 'work' ? plan.start : hhmm(s.shift_start))
  const [end, setEnd] = useState(plan.kind === 'work' ? plan.end : hhmm(s.shift_end))
  const [note, setNote] = useState((plan.kind === 'work' || plan.kind === 'rest' ? plan.note : null) ?? '')
  const [error, setError] = useState<string | null>(null)
  const changed = plan.kind !== 'leave' && plan.kind !== 'none' && plan.changed

  async function save() {
    const row =
      mode === 'rest'
        ? { staff_id: s.id, date, off: true, shift: null, shift_start: null, shift_end: null, note: note.trim() || null }
        : { staff_id: s.id, date, off: false, shift, shift_start: start, shift_end: end, note: note.trim() || null }
    const { error } = await supabase.from('staff_shift_overrides').upsert({ ...row, updated_at: new Date().toISOString() })
    if (error) return setError(error.message)
    onSaved()
  }
  async function reset() {
    await supabase.from('staff_shift_overrides').delete().eq('staff_id', s.id).eq('date', date)
    onSaved()
  }

  return (
    <Modal title={`${name(s)} · ${format(parseISO(date), 'EEEE d MMMM', { locale })}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {(['work', 'rest'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`rounded-lg border px-4 py-2 text-sm ${mode === m ? 'border-ink bg-ink text-sand-100' : 'border-sand-200 bg-white'}`}>
              {m === 'work' ? t('shift.works') : t('shift.rest')}
            </button>
          ))}
        </div>
        {mode === 'work' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {SHIFTS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setShift(k)
                    setStart(k === s.shift ? hhmm(s.shift_start) : SHIFT_DEFAULTS[k][0])
                    setEnd(k === s.shift ? hhmm(s.shift_end) : SHIFT_DEFAULTS[k][1])
                  }}
                  className={`rounded-lg px-3 py-2 text-sm ring-1 ring-inset ${shift === k ? SHIFT_STYLE[k] + ' font-semibold' : 'bg-white ring-sand-200'}`}
                >
                  {SHIFT_ICON[k]} {t(`shift.kind_${k}`)}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className="label">{t('shift.start')}</span>
                <input type="time" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
              </label>
              <label>
                <span className="label">{t('shift.end')}</span>
                <input type="time" className="input" value={end} onChange={(e) => setEnd(e.target.value)} />
              </label>
            </div>
          </div>
        )}
        <label className="block">
          <span className="label">{t('shift.note')}</span>
          <input className="input" maxLength={200} placeholder={t('shift.notePh')} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn bg-zellige-500 px-4 py-2 text-white hover:bg-zellige-700" onClick={save}>
            {t('common.save')}
          </button>
          {changed && (
            <button className="btn-ghost px-4 py-2" onClick={reset}>
              {t('shift.backToUsual')}
            </button>
          )}
          <button className="btn-ghost ms-auto px-4 py-2" onClick={onClose}>
            {t('common.cancel')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
