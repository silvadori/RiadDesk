import { addMonths, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal } from '../components/Modal'
import { Kpi, PageHeader, Tabs } from '../components/PageHeader'
import { TimeClock } from '../components/TimeClock'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { downloadCsv } from '../lib/csv'
import { dateLocale, mad, todayIso } from '../lib/dates'
import { HOLIDAY_YEARS, moroccanHolidays } from '../lib/holidays'
import { cpBalance, leaveWorkingDays, monthsOfService, payLine, type PayLeave } from '../lib/payroll'
import { supabase } from '../lib/supabase'
import type { ContractType, HolidayRow, Staff as StaffT, StaffLeave } from '../lib/types'
import { confirmDialog, promptDialog } from '../lib/dialog'
import { TeamSchedule } from '../components/TeamSchedule'
import { SHIFT_DEFAULTS, SHIFTS, TEAMS, hhmm, type ShiftKind } from '../lib/schedule'

const KINDS: StaffLeave['kind'][] = ['paid', 'special', 'sick', 'unjustified', 'unpaid', 'other']
const CONTRACTS: ContractType[] = ['cdi', 'cdd', 'seasonal', 'internship', 'other']
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]
const initials = (s: StaffT) => `${(s.first_name ?? s.full_name)[0] ?? ''}${(s.last_name ?? '')[0] ?? ''}`.toUpperCase()
const displayName = (s: StaffT) => [s.first_name, s.last_name].filter(Boolean).join(' ') || s.full_name

export function Staff() {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const locale = dateLocale(i18n.language)
  const today = todayIso()
  const [staff, setStaff] = useState<StaffT[]>([])
  const [leaves, setLeaves] = useState<StaffLeave[]>([])
  const [holidays, setHolidays] = useState<HolidayRow[]>([])
  const [adjust, setAdjust] = useState<Record<string, { amount: number; note: string | null }>>({})
  const [month, setMonth] = useState(today.slice(0, 7))
  const [editing, setEditing] = useState<Partial<StaffT> | null>(null)
  const [leaveFor, setLeaveFor] = useState<StaffT | null>(null)
  const [showHolidays, setShowHolidays] = useState(false)
  // onglets : équipe & paie / pointage
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'clock' ? 'clock' : 'team'

  const load = useCallback(async () => {
    if (!property) return
    const { data } = await supabase.from('staff').select('*').eq('property_id', property.id).order('active', { ascending: false }).order('full_name')
    const list = (data ?? []) as StaffT[]
    setStaff(list)
    const ids = list.map((s) => s.id)
    const [l, h] = await Promise.all([
      ids.length ? supabase.from('staff_leaves').select('*').in('staff_id', ids).order('start_date', { ascending: false }) : Promise.resolve({ data: [] }),
      supabase.from('holidays').select('*').eq('property_id', property.id).order('date'),
    ])
    setLeaves((l.data ?? []) as StaffLeave[])
    setHolidays((h.data ?? []) as HolidayRow[])
  }, [property])

  const loadAdjustments = useCallback(async () => {
    if (!staff.length) return setAdjust({})
    const { data } = await supabase
      .from('payroll_adjustments')
      .select('*')
      .in(
        'staff_id',
        staff.map((s) => s.id),
      )
      .eq('month', `${month}-01`)
    setAdjust(Object.fromEntries((data ?? []).map((a) => [a.staff_id, { amount: Number(a.amount_mad), note: a.note }])))
  }, [staff, month])

  useEffect(() => {
    load()
    // données modifiées ailleurs (autre onglet, autre utilisateur) : on recharge au retour sur la page
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [load])
  useEffect(() => {
    loadAdjustments()
  }, [loadAdjustments])

  const holidaySet = useMemo(() => new Set(holidays.map((h) => h.date)), [holidays])
  const payLeaves = leaves as PayLeave[]
  const active = staff.filter((s) => s.active)
  const lines = active.map((s) => ({ s, line: payLine(s, payLeaves, holidaySet, month, adjust[s.id]?.amount ?? 0) }))
  const totals = lines.reduce(
    (acc, { line }) => ({
      base: acc.base + line.baseDue,
      meals: acc.meals + line.meals,
      bonus: acc.bonus + line.holidayBonus,
      deduction: acc.deduction + line.deduction,
      adj: acc.adj + line.adjustment,
      net: acc.net + line.net,
    }),
    { base: 0, meals: 0, bonus: 0, deduction: 0, adj: 0, net: 0 },
  )
  const cpTotal = active.reduce((sum, s) => sum + cpBalance(s, payLeaves, holidaySet, today).left, 0)
  const soon = active.flatMap((s) =>
    (
      [
        ['contract', s.contract_end],
        ['trial', s.trial_end],
      ] as const
    )
      .filter(([, d]) => d && d >= today && differenceInCalendarDays(parseISO(d), parseISO(today)) <= 45)
      .map(([k, d]) => ({ s, kind: k, date: d! })),
  )
  const monthHolidays = holidays.filter((h) => h.date.startsWith(month))
  const year = Number(month.slice(0, 4))
  const missingYears = HOLIDAY_YEARS.filter((y) => !holidays.some((h) => h.date.startsWith(String(y))))

  async function editAdjustment(s: StaffT) {
    const cur = adjust[s.id]
    const amount = await promptDialog(t('hr2.adjustPrompt', { name: displayName(s) }), String(cur?.amount ?? 0))
    if (amount === null) return
    const value = Number(amount.replace(',', '.'))
    if (!Number.isFinite(value)) return
    if (value === 0) await supabase.from('payroll_adjustments').delete().eq('staff_id', s.id).eq('month', `${month}-01`)
    else {
      const note = (await promptDialog(t('hr2.adjustNote'), cur?.note ?? '')) ?? null
      await supabase.from('payroll_adjustments').upsert({ staff_id: s.id, month: `${month}-01`, amount_mad: value, note, updated_at: new Date().toISOString() })
    }
    loadAdjustments()
  }

  async function loadHolidays(y: number) {
    if (!property) return
    await supabase.from('holidays').upsert(
      moroccanHolidays(y).map((h) => ({ ...h, property_id: property.id })),
      { onConflict: 'property_id,date', ignoreDuplicates: true },
    )
    load()
  }

  function exportPayroll() {
    downloadCsv(`salaires-${month}.csv`, [
      ['Salarié', 'Poste', 'Jours théoriques', 'CP', 'Absences', 'Travaillés', 'Base due', 'Paniers', 'Prime férié', 'Retenue', 'Ajustement', 'Net à verser'],
      ...lines.map(({ s, line }) => [
        displayName(s),
        s.role ?? '',
        line.theo,
        line.cp,
        line.abs,
        line.worked,
        line.baseDue.toFixed(2),
        line.meals.toFixed(2),
        line.holidayBonus.toFixed(2),
        line.deduction.toFixed(2),
        line.adjustment.toFixed(2),
        line.net.toFixed(2),
      ]),
    ])
  }

  const cell = 'px-3 py-3 text-end tabular-nums whitespace-nowrap'
  const dot = <span className="text-stone-300">·</span>

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('hr.title')}
        subtitle={t('hr2.subtitle')}
        actions={
          <button
            className="btn-primary"
            onClick={() =>
              setEditing({
                active: true,
                hired_on: today,
                contract_type: 'cdi',
                rest_day: 0,
                meal_included: true,
                meal_allowance_mad: 0,
                team: 'other',
                shift: 'normal',
                shift_start: '09:00',
                shift_end: '17:00',
              })
            }
          >
            + {t('hr2.newEmployee')}
          </button>
        }
      />

      <Tabs
        label={t('nav.staff')}
        value={tab}
        onChange={(v) => setParams(v === 'team' ? {} : { tab: v })}
        options={[
          { value: 'team', label: t('clock.tabTeam') },
          { value: 'clock', label: `⏱️ ${t('clock.tabClock')}` },
        ]}
      />

      {tab === 'clock' && <TimeClock staff={staff} leaves={leaves} holidays={holidaySet} />}

      {tab === 'team' && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <Kpi
              tone="dark"
              label={t('hr2.activeStaff')}
              value={active.length}
              hint={`${t('hr.payroll')} : ${mad(active.reduce((s, x) => s + Number(x.monthly_salary_mad ?? 0), 0))}`}
            />
            <Kpi label={t('hr2.cpToSettle')} value={`${cpTotal.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} j`} hint={t('hr2.cpRule')} />
            <Kpi
              label={t('hr2.expiring')}
              value={soon.length}
              tone={soon.length ? 'danger' : 'default'}
              hint={
                soon.length
                  ? soon.map((x) => `${displayName(x.s)} · ${t(`hr2.end_${x.kind}`)} ${format(parseISO(x.date), 'dd/MM')}`).join(' — ')
                  : t('hr2.nothingExpiring')
              }
            />
          </div>

          {/* Planning de l'équipe (shifts jour / nuit, repos, congés) */}
          <TeamSchedule staff={staff} leaves={leaves} holidays={holidaySet} />

          {/* Salaires du mois */}
          <section className="card overflow-hidden p-0">
            <div className="flex flex-wrap items-start gap-4 p-5">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl font-semibold">
                  {t('hr2.payrollTitle')} <span className="font-normal text-stone-400">— {property?.name}</span>
                </h2>
                <p className="mt-1 max-w-3xl text-xs leading-relaxed text-stone-500">
                  {t('hr2.payrollHelp')}
                  {monthHolidays.length > 0 &&
                    ` ${t('hr2.monthHolidays')} : ${monthHolidays.map((h) => `${format(parseISO(h.date), 'd MMM', { locale })} (${h.name})`).join(', ')}.`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center rounded-xl border border-sand-200 bg-white" dir="ltr">
                  <button
                    className="px-3 py-2 text-stone-500 hover:text-ink"
                    onClick={() => setMonth(format(addMonths(parseISO(`${month}-01`), -1), 'yyyy-MM'))}
                  >
                    ‹
                  </button>
                  <span className="min-w-36 text-center font-display font-semibold capitalize">{format(parseISO(`${month}-01`), 'MMMM yyyy', { locale })}</span>
                  <button
                    className="px-3 py-2 text-stone-500 hover:text-ink"
                    onClick={() => setMonth(format(addMonths(parseISO(`${month}-01`), 1), 'yyyy-MM'))}
                  >
                    ›
                  </button>
                </div>
                <button className="btn-ghost px-3" onClick={exportPayroll} disabled={!lines.length} title={t('acc.exportCsv')}>
                  ⤓
                </button>
              </div>
            </div>
            {missingYears.includes(year) && (
              <div className="mx-5 mb-4 flex items-center gap-3 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-800">
                {t('hr2.noHolidays', { year })}
                <button className="ms-auto font-medium underline" onClick={() => loadHolidays(year)}>
                  {t('hr2.loadHolidays', { year })}
                </button>
              </div>
            )}
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t('hr2.payrollTitle')}>
              <table className="w-full text-sm">
                <thead className="border-y border-sand-200 bg-sand-50 text-[11px] tracking-wider text-stone-500 uppercase">
                  <tr>
                    <th className="px-5 py-2.5 text-start font-medium">{t('hr2.col_employee')}</th>
                    <th className="px-3 text-end font-medium" title={t('hr2.tip_theo')}>
                      {t('hr2.col_theo')}
                    </th>
                    <th className="px-3 text-end font-medium">{t('hr2.col_cp')}</th>
                    <th className="px-3 text-end font-medium">{t('hr2.col_abs')}</th>
                    <th className="border-e border-sand-200 px-3 text-end font-medium">{t('hr2.col_worked')}</th>
                    <th className="px-3 text-end font-medium">{t('hr2.col_base')}</th>
                    <th className="px-3 text-end font-medium">{t('hr2.col_meals')}</th>
                    <th className="px-3 text-end font-medium">{t('hr2.col_holiday')}</th>
                    <th className="px-3 text-end font-medium">{t('hr2.col_deduction')}</th>
                    <th className="border-e border-sand-200 px-3 text-end font-medium">{t('hr2.col_adjust')}</th>
                    <th className="px-5 text-end font-medium">{t('hr2.col_net')}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.length === 0 && (
                    <tr>
                      <td colSpan={11} className="p-10 text-center text-stone-400">
                        {t('hr.none')}
                      </td>
                    </tr>
                  )}
                  {lines.map(({ s, line }) => (
                    <tr key={s.id} className="border-b border-sand-100">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zellige-500 text-xs font-semibold text-white">
                            {initials(s)}
                          </span>
                          <div className="whitespace-nowrap">
                            <div className="font-medium">{displayName(s)}</div>
                            <div className="text-xs text-stone-500">
                              {s.role || '—'} · {t('hr2.rest')} {format(new Date(2024, 0, 7 + s.rest_day), 'EEEE', { locale })}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className={cell}>{line.theo}</td>
                      <td className={cell}>{line.cp || dot}</td>
                      <td
                        className={cell}
                        title={Object.entries(line.absDetail)
                          .map(([k, n]) => `${t(`hr.${k}`)} : ${n}`)
                          .join(' · ')}
                      >
                        {line.abs ? <span className="cursor-help underline decoration-dotted">{line.abs}</span> : dot}
                      </td>
                      <td className={`${cell} border-e border-sand-200 font-semibold`}>{line.worked}</td>
                      <td className={`${cell} font-medium`}>{mad(line.baseDue)}</td>
                      <td className={cell}>{line.meals ? `+${Math.round(line.meals)}` : dot}</td>
                      <td className={`${cell} text-zellige-700`}>{line.holidayBonus ? `+${Math.round(line.holidayBonus)}` : dot}</td>
                      <td className={`${cell} text-red-700`}>{line.deduction ? `−${Math.round(line.deduction)}` : dot}</td>
                      <td className={`${cell} border-e border-sand-200`}>
                        <button
                          className="rounded-lg border border-sand-200 px-2 py-1 text-xs hover:bg-sand-50"
                          onClick={() => editAdjustment(s)}
                          title={adjust[s.id]?.note ?? t('hr2.adjustHelp')}
                        >
                          {line.adjustment ? `${line.adjustment > 0 ? '+' : ''}${Math.round(line.adjustment)}` : '✎'}
                        </button>
                      </td>
                      <td className="px-5 py-3 text-end">
                        <span className="rounded-lg bg-zellige-50 px-3 py-1.5 font-semibold text-zellige-700 tabular-nums">{mad(line.net)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                {lines.length > 0 && (
                  <tfoot className="bg-sand-50 font-semibold">
                    <tr>
                      <td className="px-5 py-3" colSpan={5}>
                        {t('hr2.total', { count: lines.length })}
                      </td>
                      <td className={cell}>{mad(totals.base)}</td>
                      <td className={cell}>{totals.meals ? `+${Math.round(totals.meals)}` : dot}</td>
                      <td className={`${cell} text-zellige-700`}>{totals.bonus ? `+${Math.round(totals.bonus)}` : dot}</td>
                      <td className={`${cell} text-red-700`}>{totals.deduction ? `−${Math.round(totals.deduction)}` : dot}</td>
                      <td className={`${cell} border-e border-sand-200`}>{totals.adj ? Math.round(totals.adj) : dot}</td>
                      <td className="px-5 py-3 text-end">
                        <span className="rounded-lg bg-zellige-500 px-3 py-1.5 text-white tabular-nums">{mad(totals.net)}</span>
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
            <p className="px-5 py-4 text-xs leading-relaxed text-stone-500">{t('hr2.netFormula')}</p>
          </section>

          {/* Fiches salariés */}
          <div className="space-y-3">
            {staff.map((s) => {
              const b = cpBalance(s, payLeaves, holidaySet, today)
              const yearLeaves = leaves.filter((l) => l.staff_id === s.id && l.start_date.startsWith(String(new Date().getFullYear())))
              const cpTaken = yearLeaves.filter((l) => l.kind === 'paid').reduce((n, l) => n + leaveWorkingDays(l, s.rest_day, holidaySet), 0)
              const unjust = yearLeaves.filter((l) => l.kind === 'unjustified').reduce((n, l) => n + leaveWorkingDays(l, s.rest_day, holidaySet), 0)
              const recent = leaves.filter((l) => l.staff_id === s.id).slice(0, 3)
              return (
                <div key={s.id} className={`card flex flex-wrap items-center gap-4 ${s.active ? '' : 'opacity-60'}`}>
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-zellige-500 font-semibold text-white">
                    {initials(s)}
                  </span>
                  <div className="min-w-48 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{displayName(s)}</span>
                      <span className="chip bg-sand-100 text-stone-700 ring-sand-200 uppercase">{t(`hr2.contract_${s.contract_type}`)}</span>
                      {!s.active && <span className="chip bg-stone-100 text-stone-500 ring-stone-200">{t('hr.inactive')}</span>}
                    </div>
                    <div className="text-sm text-stone-500">
                      {s.role || '—'} · {t('hr2.hiredOn', { date: format(parseISO(s.hired_on), 'd MMM yyyy', { locale }) })} ·{' '}
                      {t('hr2.months', { count: monthsOfService(s.hired_on, today) })}
                      {s.contract_end && ` · ${t('hr2.end_contract')} ${format(parseISO(s.contract_end), 'dd/MM/yyyy')}`}
                    </div>
                    {recent.length > 0 && (
                      <div className="mt-1 text-xs text-stone-400">
                        {recent
                          .map((l) => `${t(`hr.${l.kind}`)} ${format(parseISO(l.start_date), 'dd/MM')}→${format(parseISO(l.end_date), 'dd/MM')}`)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <div className="min-w-20 rounded-xl bg-zellige-50 px-3 py-2 text-center">
                      <div className="font-display text-xl font-semibold text-zellige-700">{b.left.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}</div>
                      <div className="text-[10px] tracking-wider text-zellige-700 uppercase">{t('hr2.cpAvailable')}</div>
                    </div>
                    <div className="min-w-20 rounded-xl bg-blue-50 px-3 py-2 text-center">
                      <div className="font-display text-xl font-semibold text-blue-800">{cpTaken}</div>
                      <div className="text-[10px] tracking-wider text-blue-800 uppercase">{t('hr2.cpTaken')}</div>
                    </div>
                    <div className="min-w-20 rounded-xl bg-amber-50 px-3 py-2 text-center">
                      <div className="font-display text-xl font-semibold text-amber-800">{unjust}</div>
                      <div className="text-[10px] tracking-wider text-amber-800 uppercase">{t('hr2.unjustified')}</div>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setLeaveFor(s)}>
                      + {t('hr2.absence')}
                    </button>
                    <button className="text-xs text-brand-600 hover:underline" onClick={() => setEditing(s)}>
                      {t('common.edit')}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Jours fériés */}
          <section className="card">
            <button className="flex w-full items-center gap-3 text-start" onClick={() => setShowHolidays(!showHolidays)}>
              <span className="eyebrow">📅 {t('hr2.holidaysTitle')}</span>
              <span className="ms-auto text-xs text-stone-500">
                {showHolidays ? t('hr2.hide') : t('hr2.show')} · {holidays.length}
              </span>
            </button>
            <p className="mt-2 text-xs text-stone-500">{t('hr2.holidaysHelp')}</p>
            {showHolidays && (
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap gap-2">
                  {missingYears.map((y) => (
                    <button key={y} className="btn-ghost px-3 py-1.5 text-xs" onClick={() => loadHolidays(y)}>
                      + {t('hr2.loadHolidays', { year: y })}
                    </button>
                  ))}
                </div>
                <ul className="divide-y divide-sand-100 rounded-xl border border-sand-200">
                  {holidays.map((h) => (
                    <li key={h.date} className="flex items-center gap-3 px-4 py-2 text-sm">
                      <span className="w-36 tabular-nums">{format(parseISO(h.date), 'EEE d MMM yyyy', { locale })}</span>
                      <span className="flex-1">{h.name}</span>
                      {h.religious && <span className="chip bg-amber-50 text-amber-800 ring-amber-200">{t('hr2.provisional')}</span>}
                      <button
                        className="text-xs text-brand-600 hover:underline"
                        onClick={async () => {
                          const nd = await promptDialog(t('hr2.moveHoliday', { name: h.name }), h.date, { inputType: 'date' })
                          if (!nd || !/^\d{4}-\d{2}-\d{2}$/.test(nd) || nd === h.date) return
                          await supabase.from('holidays').delete().eq('property_id', h.property_id).eq('date', h.date)
                          await supabase.from('holidays').insert({ ...h, date: nd, religious: false })
                          load()
                        }}
                      >
                        {t('common.edit')}
                      </button>
                      <button
                        className="text-xs text-stone-400 hover:text-red-600"
                        onClick={async () => {
                          await supabase.from('holidays').delete().eq('property_id', h.property_id).eq('date', h.date)
                          load()
                        }}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <p className="text-xs text-stone-500">{t('hr.legalNote')}</p>
        </>
      )}

      {editing && <StaffForm initial={editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), load())} />}
      {leaveFor && <LeaveForm staff={leaveFor} holidays={holidaySet} onClose={() => setLeaveFor(null)} onSaved={() => (setLeaveFor(null), load())} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Fiche salarié
// ---------------------------------------------------------------------------
function StaffForm({ initial, onClose, onSaved }: { initial: Partial<StaffT>; onClose: () => void; onSaved: () => void }) {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const locale = dateLocale(i18n.language)
  const [s, setS] = useState<Partial<StaffT>>({ ...initial, first_name: initial.first_name ?? (initial.full_name ? initial.full_name.split(' ')[0] : '') })
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof StaffT>(k: K, v: StaffT[K]) => setS({ ...s, [k]: v })
  const num = (v: unknown) => (v === undefined || v === null || String(v) === '' ? null : Number(v))

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!property) return
    const payload = {
      property_id: property.id,
      first_name: s.first_name?.trim() || null,
      last_name: s.last_name?.trim() || null,
      full_name: [s.first_name, s.last_name].filter(Boolean).join(' ').trim(),
      role: s.role || null,
      phone: s.phone || null,
      email: s.email || null,
      address: s.address || null,
      birth_date: s.birth_date || null,
      cin: s.cin || null,
      cnss_number: s.cnss_number || null,
      hired_on: s.hired_on,
      contract_type: s.contract_type ?? 'cdi',
      contract_end: s.contract_type === 'cdi' ? null : s.contract_end || null,
      trial_end: s.trial_end || null,
      rest_day: s.rest_day ?? 0,
      team: s.team ?? 'other',
      shift: s.shift ?? 'normal',
      shift_start: s.shift_start || SHIFT_DEFAULTS[s.shift ?? 'normal'][0],
      shift_end: s.shift_end || SHIFT_DEFAULTS[s.shift ?? 'normal'][1],
      monthly_salary_mad: num(s.monthly_salary_mad),
      meal_allowance_mad: num(s.meal_allowance_mad) ?? 0,
      meal_included: s.meal_included ?? true,
      notes: s.notes || null,
      active: s.active ?? true,
    }
    if (s.id) {
      const { data, error } = await supabase.from('staff').update(payload).eq('id', s.id).select('id')
      if (error) return setError(error.code === '42501' ? t('hr2.notAllowed') : error.message)
      if (!data?.length) {
        alert(t('hr2.staffGone', { name: displayName(s as StaffT) }))
        return onSaved()
      }
    } else {
      const { error } = await supabase.from('staff').insert(payload)
      if (error) return setError(error.code === '42501' ? t('hr2.notAllowed') : error.message)
    }
    onSaved()
  }

  const field = (label: string, node: ReactNode, wide = false) => (
    <label className={wide ? 'sm:col-span-2' : ''}>
      <span className="label">{label}</span>
      {node}
    </label>
  )

  return (
    <Modal title={s.id ? displayName(s as StaffT) : t('hr2.newEmployee')} onClose={onClose}>
      <form onSubmit={save} className="grid max-h-[75vh] gap-3 overflow-y-auto pe-1 sm:grid-cols-2">
        {field(`${t('hr2.firstName')} *`, <input className="input" required value={s.first_name ?? ''} onChange={(e) => set('first_name', e.target.value)} />)}
        {field(`${t('hr2.lastName')} *`, <input className="input" required value={s.last_name ?? ''} onChange={(e) => set('last_name', e.target.value)} />)}
        {field(t('hr.role'), <input className="input" placeholder={t('hr2.rolePh')} value={s.role ?? ''} onChange={(e) => set('role', e.target.value)} />)}
        {field(t('hr.phone'), <input className="input" dir="ltr" value={s.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />)}
        {field(t('hr2.address'), <input className="input" value={s.address ?? ''} onChange={(e) => set('address', e.target.value)} />, true)}
        {field(t('auth.email'), <input className="input" type="email" dir="ltr" autoComplete="off" value={s.email ?? ''} onChange={(e) => set('email', e.target.value)} />)}
        {field(t('hr2.birthDate'), <input className="input" type="date" value={s.birth_date ?? ''} onChange={(e) => set('birth_date', e.target.value)} />)}
        {field(t('hr2.cin'), <input className="input" value={s.cin ?? ''} onChange={(e) => set('cin', e.target.value.toUpperCase())} />)}
        {field(t('hr.cnss'), <input className="input" value={s.cnss_number ?? ''} onChange={(e) => set('cnss_number', e.target.value)} />)}

        <div className="eyebrow border-t border-sand-100 pt-4 sm:col-span-2">{t('hr2.contract')}</div>
        {field(
          `${t('hr2.hiredOnLabel')} *`,
          <input className="input" type="date" required value={s.hired_on ?? ''} onChange={(e) => set('hired_on', e.target.value)} />,
        )}
        {field(
          t('hr2.contractType'),
          <select className="input" value={s.contract_type ?? 'cdi'} onChange={(e) => set('contract_type', e.target.value as ContractType)}>
            {CONTRACTS.map((c) => (
              <option key={c} value={c}>
                {t(`hr2.contract_${c}`)}
              </option>
            ))}
          </select>,
        )}
        {s.contract_type &&
          s.contract_type !== 'cdi' &&
          field(
            t('hr2.contractEnd'),
            <input className="input" type="date" min={s.hired_on} value={s.contract_end ?? ''} onChange={(e) => set('contract_end', e.target.value)} />,
          )}
        {field(
          t('hr2.trialEnd'),
          <input className="input" type="date" min={s.hired_on} value={s.trial_end ?? ''} onChange={(e) => set('trial_end', e.target.value)} />,
        )}
        {field(
          t('hr2.restDay'),
          <select className="input capitalize" value={s.rest_day ?? 0} onChange={(e) => set('rest_day', Number(e.target.value))}>
            {WEEKDAYS.map((d) => (
              <option key={d} value={d}>
                {format(new Date(2024, 0, 7 + d), 'EEEE', { locale })}
              </option>
            ))}
          </select>,
        )}
        <div className="eyebrow border-t border-sand-100 pt-4 sm:col-span-2">{t('shift.formTitle')}</div>
        {field(
          t('shift.team'),
          <select className="input" value={s.team ?? 'other'} onChange={(e) => set('team', e.target.value as StaffT['team'])}>
            {TEAMS.map((k) => (
              <option key={k} value={k}>
                {t(`shift.team_${k}`)}
              </option>
            ))}
          </select>,
        )}
        {field(
          t('shift.usualShift'),
          <select
            className="input"
            value={s.shift ?? 'normal'}
            onChange={(e) => {
              const k = e.target.value as ShiftKind
              setS({ ...s, shift: k, shift_start: SHIFT_DEFAULTS[k][0], shift_end: SHIFT_DEFAULTS[k][1] })
            }}
          >
            {SHIFTS.map((k) => (
              <option key={k} value={k}>
                {t(`shift.kind_${k}`)}
              </option>
            ))}
          </select>,
        )}
        {field(
          t('shift.start'),
          <input className="input" type="time" required value={hhmm(s.shift_start) || '09:00'} onChange={(e) => set('shift_start', e.target.value)} />,
        )}
        {field(
          t('shift.end'),
          <input className="input" type="time" required value={hhmm(s.shift_end) || '17:00'} onChange={(e) => set('shift_end', e.target.value)} />,
        )}

        {field(
          t('hr2.netSalary'),
          <input
            className="input"
            type="number"
            min={0}
            value={s.monthly_salary_mad ?? ''}
            onChange={(e) => set('monthly_salary_mad', e.target.value === '' ? null : Number(e.target.value))}
          />,
        )}
        <div>
          {field(
            t('hr2.meal'),
            <input
              className="input"
              type="number"
              min={0}
              placeholder={t('hr2.mealPh')}
              disabled={s.meal_included}
              value={s.meal_included ? '' : (s.meal_allowance_mad ?? '')}
              onChange={(e) => set('meal_allowance_mad', Number(e.target.value))}
            />,
          )}
          <label className="mt-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={s.meal_included ?? true} onChange={(e) => set('meal_included', e.target.checked)} /> {t('hr2.mealIncluded')}
          </label>
        </div>
        {field(t('hr2.notes'), <textarea className="input" rows={2} value={s.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />, true)}
        {s.id && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={s.active ?? true} onChange={(e) => set('active', e.target.checked)} /> {t('hr2.activeLabel')}
          </label>
        )}
        {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn-primary">{s.id ? t('common.save') : t('hr2.addEmployee')}</button>
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          {s.id && (
            <button
              type="button"
              className="btn ms-auto text-red-600 hover:bg-red-50"
              onClick={async () => {
                if (!(await confirmDialog(t('common.confirmDelete'), { danger: true, okLabel: t('common.delete') }))) return
                await supabase.from('staff').delete().eq('id', s.id!)
                onSaved()
              }}
            >
              {t('common.delete')}
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Absence / congé
// ---------------------------------------------------------------------------
function LeaveForm({ staff, holidays, onClose, onSaved }: { staff: StaffT; holidays: Set<string>; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<StaffLeave['kind']>('paid')
  const [from, setFrom] = useState(todayIso())
  const [to, setTo] = useState(todayIso())
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const days = from <= to ? leaveWorkingDays({ start_date: from, end_date: to }, staff.rest_day, holidays) : 0

  async function save(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('staff_leaves').insert({ staff_id: staff.id, kind, start_date: from, end_date: to, note: note || null })
    if (error) {
      const { data: still } = await supabase.from('staff').select('id').eq('id', staff.id).maybeSingle()
      if (!still) {
        alert(t('hr2.staffGone', { name: displayName(staff) }))
        return onSaved() // ferme la fenêtre et recharge la liste
      }
      return setError(error.code === '42501' ? t('hr2.notAllowed') : error.message)
    }
    onSaved()
  }

  return (
    <Modal title={`${t('hr2.absence')} · ${displayName(staff)}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`rounded-xl border px-3 py-2 text-start text-sm ${kind === k ? 'border-ink bg-ink text-white' : 'border-sand-200 bg-white hover:bg-sand-50'}`}
            >
              <div className="font-medium">{t(`hr.${k}`)}</div>
              <div className={`text-[11px] ${kind === k ? 'text-stone-300' : 'text-stone-500'}`}>{t(`hr2.kindHelp_${k}`)}</div>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className="label">{t('hr.from')}</span>
            <input className="input" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            <span className="label">{t('hr.to')}</span>
            <input className="input" type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <p className="text-sm text-stone-600">{t('hr2.workingDays', { count: days })}</p>
        <input className="input" placeholder={t('reservation.notes')} value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary">{t('common.save')}</button>
      </form>
    </Modal>
  )
}
