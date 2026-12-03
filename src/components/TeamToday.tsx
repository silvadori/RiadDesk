import { addDays, format } from 'date-fns'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { todayIso } from '../lib/dates'
import { dayPlan, onDutyNow, sortTeam, type ShiftOverride } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import type { Staff, StaffLeave } from '../lib/types'

const ICON = { day: '☀️', night: '🌙', normal: '🕘' } as const
const name = (s: Staff) => [s.first_name, s.last_name].filter(Boolean).join(' ') || s.full_name

/** Tableau de bord : qui travaille aujourd'hui, à quelle heure, qui est en service et qui est absent */
export function TeamToday() {
  const { t } = useTranslation()
  const { property } = useApp()
  const today = todayIso()
  const yesterday = format(addDays(new Date(), -1), 'yyyy-MM-dd')
  const [data, setData] = useState<{ staff: Staff[]; leaves: StaffLeave[]; overrides: ShiftOverride[]; holidays: Set<string> } | null>(null)

  useEffect(() => {
    if (!property) return
    ;(async () => {
      const { data: st } = await supabase.from('staff').select('*').eq('property_id', property.id).eq('active', true)
      const staff = sortTeam((st ?? []) as Staff[])
      if (!staff.length) return setData({ staff, leaves: [], overrides: [], holidays: new Set() })
      const ids = staff.map((s) => s.id)
      const [l, o, h] = await Promise.all([
        supabase.from('staff_leaves').select('*').in('staff_id', ids).lte('start_date', today).gte('end_date', yesterday),
        supabase.from('staff_shift_overrides').select('*').in('staff_id', ids).gte('date', yesterday).lte('date', today),
        supabase.from('holidays').select('date').eq('property_id', property.id).gte('date', yesterday).lte('date', today),
      ])
      setData({
        staff,
        leaves: (l.data ?? []) as StaffLeave[],
        overrides: (o.data ?? []) as ShiftOverride[],
        holidays: new Set((h.data ?? []).map((x) => x.date as string)),
      })
    })()
  }, [property, today, yesterday])

  // staff réservé aux propriétaires : rien à afficher pour les autres membres ou sans équipe
  if (!data || !data.staff.length) return null
  const nowHHMM = format(new Date(), 'HH:mm')
  const plans = data.staff.map((s) => ({ s, p: dayPlan(s, today, data.leaves, data.overrides, data.holidays) }))
  const working = plans.filter((x) => x.p.kind === 'work')
  const off = plans.filter((x) => x.p.kind === 'rest' || x.p.kind === 'leave')

  return (
    <section className="card">
      <div className="mb-3 flex items-center gap-2">
        <div>
          <div className="section-title">{t('shift.today')}</div>
          <div className="text-xs text-stone-500">{t('shift.todaySub')}</div>
        </div>
        <Link to="/staff#planning-equipe" className="ms-auto text-xs text-brand-600 hover:underline">
          {t('shift.seeAll')} →
        </Link>
      </div>
      {working.length === 0 ? (
        <p className="text-sm text-stone-500">{t('shift.nobody')}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {working.map(({ s, p }) => {
            const duty = onDutyNow(s, today, yesterday, nowHHMM, data.leaves, data.overrides, data.holidays)
            return (
              <li key={s.id} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${duty ? 'bg-zellige-50' : 'bg-sand-50'}`}>
                <span className="text-lg">{p.kind === 'work' ? ICON[p.shift] : ''}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-ink">{name(s)}</div>
                  <div className="text-xs text-stone-500">
                    {t(`shift.team_${s.team}`)} · <span dir="ltr">{p.kind === 'work' && `${p.start}–${p.end}`}</span>
                  </div>
                  {duty && (
                    <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-zellige-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-zellige-500" />
                      {t('shift.onDuty')}
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {off.length > 0 && (
        <p className="mt-3 text-xs text-stone-500">
          <span className="font-medium text-ink-soft">{t('shift.off')} : </span>
          {off.map(({ s, p }) => `${name(s)} (${p.kind === 'leave' ? t(`hr.${p.leaveKind}`) : t('shift.rest')})`).join(' · ')}
        </p>
      )}
    </section>
  )
}
