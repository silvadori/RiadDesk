import { addDays, endOfMonth, format, parseISO } from 'date-fns'
import QRCode from 'qrcode'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../lib/AppContext'
import { downloadCsv } from '../lib/csv'
import { dateLocale, todayIso } from '../lib/dates'
import { confirmDialog, promptDialog } from '../lib/dialog'
import { whatsappLink } from '../lib/messages'
import { crossesMidnight, dayPlan, type ShiftOverride } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import type { Staff, StaffLeave } from '../lib/types'

interface Entry {
  id: string
  staff_id: string
  clock_in: string
  clock_out: string | null
  source: 'qr' | 'manual'
  note: string | null
  in_device: string | null
  in_distance_m: number | null
  out_distance_m: number | null
}
interface ClockSettings {
  property_id: string
  token: string
  created_at: string
  require_device: boolean
  require_gps: boolean
  lat: number | null
  lng: number | null
  radius_m: number
  one_per_day: boolean
}
interface DeviceInfo {
  pin: boolean
  label: string | null
  at: string | null
  pending: boolean
  phone: string | null
}

const LATE_GRACE = 5 // minutes de tolérance avant de compter un retard
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const localDate = (iso: string) => format(new Date(iso), 'yyyy-MM-dd')
const localHM = (iso: string) => format(new Date(iso), 'HH:mm')
const fmtDur = (m: number) => `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')}`
const entryMinutes = (e: Entry, now = Date.now()) =>
  Math.max(0, ((e.clock_out ? new Date(e.clock_out).getTime() : now) - new Date(e.clock_in).getTime()) / 60000)
const nameOf = (s: Staff) => [s.first_name, s.last_name].filter(Boolean).join(' ') || s.full_name
/** valeur pour <input type="datetime-local"> en heure locale */
const toLocalInput = (iso: string) => format(new Date(iso), "yyyy-MM-dd'T'HH:mm")

/** Équipe & RH → Pointage : borne QR, codes, présence du jour, heures du mois */
export function TimeClock({ staff, leaves, holidays }: { staff: Staff[]; leaves: StaffLeave[]; holidays: Set<string> }) {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const locale = dateLocale(i18n.language)
  const today = todayIso()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [entries, setEntries] = useState<Entry[]>([])
  const [overrides, setOverrides] = useState<ShiftOverride[]>([])
  const [devices, setDevices] = useState<Record<string, DeviceInfo>>({})
  const [settings, setSettings] = useState<ClockSettings | null>(null)
  const [invite, setInvite] = useState<{ s: Staff; url: string } | null>(null)
  const [gpsMsg, setGpsMsg] = useState<string | null>(null)
  const [token, setToken] = useState<string | null>(null)
  // mise en service de la borne : rien n'est compté (absences, heures prévues) avant cette date
  const [since, setSince] = useState<Date | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ entry: Partial<Entry> & { staff_id: string }; inV: string; outV: string; note: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [now, setNow] = useState(Date.now())
  const active = useMemo(() => staff.filter((s) => s.active), [staff])

  const monthStart = `${month}-01`
  const monthEnd = format(endOfMonth(parseISO(monthStart)), 'yyyy-MM-dd')
  const link = token ? `${window.location.origin}/pointage/${token}` : ''

  const load = useCallback(async () => {
    if (!property) return
    const from = new Date(`${monthStart < today ? monthStart : today}T00:00:00`)
    from.setDate(from.getDate() - 1) // shift de nuit commencé la veille
    const to = new Date(`${monthEnd > today ? monthEnd : today}T23:59:59`)
    const ids = staff.map((s) => s.id)
    const [en, ov, pn] = await Promise.all([
      supabase
        .from('time_entries')
        .select('*')
        .eq('property_id', property.id)
        .gte('clock_in', from.toISOString())
        .lte('clock_in', to.toISOString())
        .order('clock_in'),
      ids.length
        ? supabase
            .from('staff_shift_overrides')
            .select('*')
            .in('staff_id', ids)
            .gte('date', monthStart < today ? monthStart : today)
            .lte('date', monthEnd > today ? monthEnd : today)
        : Promise.resolve({ data: [] }),
      ids.length
        ? supabase.from('staff').select('id, phone, clock_pin_hash, clock_device_label, clock_device_at, clock_activation_expires').in('id', ids)
        : Promise.resolve({ data: [] }),
    ])
    setEntries((en.data ?? []) as Entry[])
    setOverrides((ov.data ?? []) as ShiftOverride[])
    type Row = {
      id: string
      phone: string | null
      clock_pin_hash: string | null
      clock_device_label: string | null
      clock_device_at: string | null
      clock_activation_expires: string | null
    }
    setDevices(
      Object.fromEntries(
        ((pn.data ?? []) as Row[]).map((x) => [
          x.id,
          {
            pin: !!x.clock_pin_hash,
            label: x.clock_device_label,
            at: x.clock_device_at,
            pending: !!x.clock_activation_expires && x.clock_activation_expires > new Date().toISOString(),
            phone: x.phone,
          },
        ]),
      ),
    )
  }, [property, staff, monthStart, monthEnd, today])

  useEffect(() => {
    load()
    const id = setInterval(() => {
      setNow(Date.now())
      load()
    }, 60_000)
    return () => clearInterval(id)
  }, [load])

  const getLink = useCallback(
    async (regenerate = false) => {
      if (!property) return
      const { data } = await supabase.rpc('clock_link', { p_property: property.id, p_regenerate: regenerate })
      setToken((data as string) ?? null)
      const { data: cl } = await supabase.from('clock_links').select('*').eq('property_id', property.id).maybeSingle()
      setSince(cl ? new Date(cl.created_at) : new Date())
      setSettings((cl as ClockSettings | null) ?? null)
    },
    [property],
  )
  useEffect(() => {
    getLink()
  }, [getLink])
  useEffect(() => {
    if (link) QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: '#2b3d35', light: '#ffffff' } }).then(setQr)
  }, [link])

  async function setPin(s: Staff) {
    const code = await promptDialog(t('clock.pinPrompt', { name: nameOf(s) }), '', { inputType: 'number' })
    if (code === null) return
    if (!/^\d{4,6}$/.test(code.trim())) return confirmDialog(t('clock.pinInvalid'))
    const { error } = await supabase.rpc('clock_set_pin', { p_staff: s.id, p_pin: code.trim() })
    if (error) return confirmDialog(error.message)
    load()
  }

  async function saveSettings(patch: Partial<ClockSettings>) {
    if (!settings) return
    const next = { ...settings, ...patch }
    setSettings(next)
    const { error } = await supabase.from('clock_links').update(patch).eq('property_id', settings.property_id)
    if (error) {
      setSettings(settings)
      confirmDialog(error.message)
    }
  }

  /** Position du riad : celle du téléphone du gérant, à faire sur place */
  function setRiadPosition() {
    setGpsMsg(t('clock.locating'))
    navigator.geolocation?.getCurrentPosition(
      async (p) => {
        await saveSettings({ lat: p.coords.latitude, lng: p.coords.longitude })
        setGpsMsg(t('clock.positionSaved', { accuracy: Math.round(p.coords.accuracy) }))
      },
      (e) => setGpsMsg(e.code === 1 ? t('clock.gpsDenied') : t('clock.gpsFailed')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  }

  async function linkPhone(s: Staff) {
    const { data, error } = await supabase.rpc('clock_device_invite', { p_staff: s.id })
    if (error) return confirmDialog(error.message)
    setInvite({ s, url: `${link}?activer=${data as string}` })
    load()
  }

  async function unlinkPhone(s: Staff) {
    if (!(await confirmDialog(t('clock.unlinkConfirm', { name: nameOf(s) }), { danger: true }))) return
    await supabase.rpc('clock_device_unlink', { p_staff: s.id })
    load()
  }

  /** Retard : en minutes sous 1 h, sinon en heures et minutes */
  const lateText = (m: number) => (m < 60 ? t('clock.lateMin', { count: m }) : t('clock.lateHours', { h: Math.floor(m / 60), m: String(m % 60).padStart(2, '0') }))

  // ---------- Aujourd'hui ----------
  const yesterday = format(addDays(parseISO(today), -1), 'yyyy-MM-dd')
  const nowHM = format(new Date(now), 'HH:mm')
  const todayRows = active.map((s) => {
    const plan = dayPlan(s, today, leaves, overrides, holidays)
    const mine = entries.filter((e) => e.staff_id === s.id && (localDate(e.clock_in) === today || (!e.clock_out && localDate(e.clock_in) === yesterday)))
    const first = mine[0]
    const openE = mine.find((e) => !e.clock_out)
    const last = mine[mine.length - 1]
    const worked = mine.reduce((a, e) => a + entryMinutes(e, now), 0)
    let status: { tone: string; text: string }
    const late = plan.kind === 'work' && first && localDate(first.clock_in) === today ? mins(localHM(first.clock_in)) - mins(plan.start) : 0
    if (openE) status = late > LATE_GRACE ? { tone: 'amber', text: lateText(late) } : { tone: 'green', text: t('clock.onDuty') }
    else if (first)
      status =
        late > LATE_GRACE ? { tone: 'amber', text: `${t('clock.left')} · ${lateText(late)}` } : { tone: 'stone', text: t('clock.left') }
    else if (plan.kind === 'work') {
      const startedBeforeKiosk = !since || new Date(`${today}T${plan.start}:00`) < since
      status =
        mins(nowHM) > mins(plan.start) + 15 && !crossesMidnight(plan.start, plan.end) && !startedBeforeKiosk
          ? { tone: 'red', text: t('clock.absent') }
          : startedBeforeKiosk && mins(nowHM) > mins(plan.start)
            ? { tone: 'stone', text: t('clock.notTracked') }
            : { tone: 'stone', text: t('clock.expected', { time: plan.start }) }
    } else status = { tone: 'stone', text: plan.kind === 'leave' ? t('clock.leave') : plan.kind === 'rest' ? t('clock.rest') : '—' }
    return { s, plan, first, last, openE, worked, status }
  })
  const TONE: Record<string, string> = {
    green: 'bg-zellige-50 text-zellige-700 ring-zellige-500/30',
    amber: 'bg-amber-50 text-amber-800 ring-amber-200',
    red: 'bg-red-50 text-red-700 ring-red-200',
    stone: 'bg-sand-100 text-stone-600 ring-sand-200',
  }

  // ---------- Mois ----------
  const monthRows = useMemo(() => {
    const lastDay = monthEnd < today ? monthEnd : today
    const sinceDay = since ? format(since, 'yyyy-MM-dd') : today
    const firstDay = monthStart > sinceDay ? monthStart : sinceDay
    const days: string[] = []
    for (let d = parseISO(firstDay); format(d, 'yyyy-MM-dd') <= lastDay; d = addDays(d, 1)) days.push(format(d, 'yyyy-MM-dd'))
    return staff
      .filter((s) => s.active || entries.some((e) => e.staff_id === s.id))
      .map((s) => {
        const mine = entries.filter((e) => e.staff_id === s.id && localDate(e.clock_in) >= monthStart && localDate(e.clock_in) <= monthEnd)
        const worked = mine.reduce((a, e) => a + entryMinutes(e, now), 0)
        let planned = 0
        let late = 0
        let absent = 0
        for (const d of days) {
          const p = dayPlan(s, d, leaves, overrides, holidays)
          if (p.kind !== 'work') continue
          // shift commencé avant la mise en service de la borne : non compté
          if (since && new Date(`${d}T${p.start}:00`) < since) continue
          // shift pas encore commencé (plus tard aujourd'hui) : pas encore dû
          if (new Date(`${d}T${p.start}:00`).getTime() > now) continue
          planned += mins(p.end) - mins(p.start) + (crossesMidnight(p.start, p.end) ? 1440 : 0)
          const first = mine.find((e) => localDate(e.clock_in) === d)
          if (!first) {
            if (d < today) absent++
          } else if (mins(localHM(first.clock_in)) - mins(p.start) > LATE_GRACE) late++
        }
        const days_ = new Set(mine.map((e) => localDate(e.clock_in))).size
        const toFix = mine.filter((e) => e.note?.startsWith('Départ non pointé')).length
        return { s, mine, worked, planned, late, absent, days: days_, toFix }
      })
  }, [staff, entries, leaves, overrides, holidays, monthStart, monthEnd, today, now, since])

  function exportCsv() {
    downloadCsv(`pointage-${month}.csv`, [
      ['Employé', 'Jours pointés', 'Heures pointées', 'Heures prévues', 'Écart', 'Retards', 'Absences', 'À corriger'],
      ...monthRows.map((r) => [
        nameOf(r.s),
        r.days,
        (r.worked / 60).toFixed(2),
        (r.planned / 60).toFixed(2),
        ((r.worked - r.planned) / 60).toFixed(2),
        r.late,
        r.absent,
        r.toFix,
      ]),
      [],
      ['Détail', 'Date', 'Arrivée', 'Départ', 'Durée (h)', 'Origine', 'Remarque'],
      ...monthRows.flatMap((r) =>
        r.mine.map((e) => [
          nameOf(r.s),
          localDate(e.clock_in),
          localHM(e.clock_in),
          e.clock_out ? localHM(e.clock_out) : '',
          (entryMinutes(e, now) / 60).toFixed(2),
          e.source === 'qr' ? 'QR' : 'Manuel',
          e.note ?? '',
        ]),
      ),
    ])
  }

  async function saveEdit() {
    if (!edit || !property) return
    const inIso = new Date(edit.inV).toISOString()
    const outIso = edit.outV ? new Date(edit.outV).toISOString() : null
    if (outIso && outIso < inIso) return confirmDialog(t('clock.badRange'))
    const row = { clock_in: inIso, clock_out: outIso, note: edit.note.trim() || null, edited_at: new Date().toISOString() }
    const { error } = edit.entry.id
      ? await supabase.from('time_entries').update(row).eq('id', edit.entry.id)
      : await supabase.from('time_entries').insert({ ...row, property_id: property.id, staff_id: edit.entry.staff_id, source: 'manual' })
    if (error) return confirmDialog(error.message.includes('time_entries_one_open') ? t('clock.alreadyOpen') : error.message)
    setEdit(null)
    load()
  }

  async function remove(e: Entry) {
    if (!(await confirmDialog(t('clock.deleteConfirm'), { danger: true, okLabel: t('common.delete') }))) return
    await supabase.from('time_entries').delete().eq('id', e.id)
    load()
  }

  const noPin = active.filter((s) => !devices[s.id]?.pin)
  const noPhone = settings?.require_device ? active.filter((s) => !devices[s.id]?.label && !devices[s.id]?.at) : []

  return (
    <div className="space-y-6">
      {/* Borne de pointage */}
      <section className="card grid gap-6 md:grid-cols-[200px_1fr]">
        <div className="flex flex-col items-center gap-2">
          {qr ? <img src={qr} alt="" className="w-48 rounded-xl ring-1 ring-sand-200" /> : <div className="h-48 w-48 animate-pulse rounded-xl bg-sand-100" />}
          <button className="text-xs text-stone-500 underline" onClick={() => window.print()}>
            {t('clock.print')}
          </button>
        </div>
        <div className="space-y-3">
          <h2 className="section-title">⏱️ {t('clock.kioskTitle')}</h2>
          <p className="text-sm text-ink-soft">{settings?.require_device ? t('clock.kioskHelpDevice') : t('clock.kioskHelp')}</p>
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-ghost px-3 py-1.5 text-sm"
              onClick={async () => {
                await navigator.clipboard.writeText(link)
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              }}
            >
              {copied ? `✓ ${t('team.copied')}` : `🔗 ${t('team.copyLink')}`}
            </button>
            <a className="btn-ghost px-3 py-1.5 text-sm" href={link} target="_blank" rel="noreferrer">
              ↗ {t('clock.openKiosk')}
            </a>
            <button
              className="px-2 text-xs text-stone-500 hover:underline"
              onClick={async () => (await confirmDialog(t('clock.regenerateConfirm'), { danger: true })) && getLink(true)}
            >
              {t('clock.regenerate')}
            </button>
          </div>
          <div className="rounded-xl bg-sand-50 p-3">
            <div className="mb-2 text-sm font-semibold text-ink">{t('clock.employeesTitle')}</div>
            <ul className="divide-y divide-sand-200/70">
              {active.map((s) => {
                const d = devices[s.id]
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5 text-sm">
                    <span className="min-w-28 flex-1 truncate font-medium text-ink">{nameOf(s)}</span>
                    <button className={`text-xs hover:underline ${d?.pin ? 'text-zellige-700' : 'font-semibold text-brand-600'}`} onClick={() => setPin(s)}>
                      🔢 {d?.pin ? t('clock.pinSet') : t('clock.setPin')}
                    </button>
                    {settings?.require_device &&
                      (d?.at ? (
                        <span className="flex items-center gap-2 text-xs text-zellige-700">
                          📱 {d.label || t('clock.phoneLinked')}
                          <button className="text-stone-400 hover:text-red-600 hover:underline" onClick={() => unlinkPhone(s)}>
                            {t('clock.unlink')}
                          </button>
                        </span>
                      ) : (
                        <button className="text-xs font-semibold text-brand-600 hover:underline" onClick={() => linkPhone(s)}>
                          📱 {d?.pending ? t('clock.linkPending') : t('clock.linkPhone')}
                        </button>
                      ))}
                  </li>
                )
              })}
            </ul>
            {noPin.length > 0 && <p className="mt-2 text-xs text-amber-700">{t('clock.pinsMissing', { count: noPin.length })}</p>}
            {noPhone.length > 0 && <p className="mt-1 text-xs text-amber-700">{t('clock.phonesMissing', { count: noPhone.length })}</p>}
          </div>
        </div>
      </section>

      {/* Sécurité du pointage */}
      {settings && (
        <section className="card space-y-4">
          <h2 className="section-title">🛡️ {t('clock.securityTitle')}</h2>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1" checked={settings.require_device} onChange={(e) => saveSettings({ require_device: e.target.checked })} />
            <span>
              <span className="font-medium text-ink">{t('clock.requireDevice')}</span>
              <span className="block text-xs text-stone-500">{t('clock.requireDeviceHelp')}</span>
            </span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1" checked={settings.require_gps} onChange={(e) => saveSettings({ require_gps: e.target.checked })} />
            <span className="flex-1">
              <span className="font-medium text-ink">{t('clock.requireGps')}</span>
              <span className="block text-xs text-stone-500">{t('clock.requireGpsHelp')}</span>
            </span>
          </label>
          {settings.require_gps && (
            <div className="ms-7 space-y-2 rounded-xl bg-sand-50 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className={settings.lat == null ? 'font-medium text-amber-700' : 'text-ink-soft'}>
                  📍 {settings.lat == null ? t('clock.noPosition') : t('clock.positionSet', { lat: settings.lat.toFixed(5), lng: settings.lng!.toFixed(5) })}
                </span>
                <button className="btn-ghost px-3 py-1.5 text-xs" onClick={setRiadPosition}>
                  {t('clock.useMyPosition')}
                </button>
                {settings.lat != null && (
                  <a
                    className="text-xs text-brand-600 underline"
                    href={`https://maps.google.com/?q=${settings.lat},${settings.lng}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('clock.seeMap')}
                  </a>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs text-stone-600">
                {t('clock.radius')}
                <select className="input w-28 py-1" value={settings.radius_m} onChange={(e) => saveSettings({ radius_m: Number(e.target.value) })}>
                  {[50, 100, 150, 250, 500].map((m) => (
                    <option key={m} value={m}>
                      {m} m
                    </option>
                  ))}
                </select>
              </label>
              {gpsMsg && <p className="text-xs text-stone-600">{gpsMsg}</p>}
              <p className="text-xs text-stone-500">{t('clock.gpsLimit')}</p>
            </div>
          )}
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" className="mt-1" checked={settings.one_per_day} onChange={(e) => saveSettings({ one_per_day: e.target.checked })} />
            <span>
              <span className="font-medium text-ink">{t('clock.onePerDay')}</span>
              <span className="block text-xs text-stone-500">{t('clock.onePerDayHelp')}</span>
            </span>
          </label>
        </section>
      )}

      {/* Aujourd'hui */}
      <section className="card overflow-hidden p-0">
        <h2 className="section-title border-b border-sand-100 px-5 py-3">
          {t('clock.today')} · <span className="font-normal text-stone-500 first-letter:uppercase">{format(new Date(), 'EEEE d MMMM', { locale })}</span>
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-stone-500">
              <tr>
                <th className="px-5 py-2 text-start font-medium">{t('clock.employee')}</th>
                <th className="px-3 py-2 text-start font-medium">{t('clock.planned')}</th>
                <th className="px-3 py-2 text-start font-medium">{t('clock.in')}</th>
                <th className="px-3 py-2 text-start font-medium">{t('clock.out')}</th>
                <th className="px-3 py-2 text-end font-medium">{t('clock.worked')}</th>
                <th className="px-5 py-2 text-end font-medium">{t('clock.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-100">
              {todayRows.map(({ s, plan, first, last, openE, worked, status }) => (
                <tr key={s.id}>
                  <td className="px-5 py-2.5 font-medium text-ink">{nameOf(s)}</td>
                  <td className="px-3 py-2.5 text-stone-600 tabular-nums">{plan.kind === 'work' ? `${plan.start} → ${plan.end}` : '—'}</td>
                  <td className="px-3 py-2.5 tabular-nums">{first ? localHM(first.clock_in) : '—'}</td>
                  <td className="px-3 py-2.5 tabular-nums">{openE ? '…' : last?.clock_out ? localHM(last.clock_out) : '—'}</td>
                  <td className="px-3 py-2.5 text-end tabular-nums">{worked ? fmtDur(worked) : '—'}</td>
                  <td className="px-5 py-2.5 text-end">
                    <span className={`chip ${TONE[status.tone]}`}>{status.text}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Mois */}
      <section className="card overflow-hidden p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-sand-100 px-5 py-3">
          <h2 className="section-title me-auto">{t('clock.monthTitle')}</h2>
          <input type="month" className="input w-40" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          <button className="btn-ghost px-3 py-1.5 text-sm" onClick={exportCsv}>
            ⬇ CSV
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-stone-500">
              <tr>
                <th className="px-5 py-2 text-start font-medium">{t('clock.employee')}</th>
                <th className="px-3 py-2 text-end font-medium">{t('clock.daysWorked')}</th>
                <th className="px-3 py-2 text-end font-medium">{t('clock.hoursWorked')}</th>
                <th className="px-3 py-2 text-end font-medium">{t('clock.hoursPlanned')}</th>
                <th className="px-3 py-2 text-end font-medium">{t('clock.diff')}</th>
                <th className="px-3 py-2 text-end font-medium">{t('clock.lates')}</th>
                <th className="px-5 py-2 text-end font-medium">{t('clock.absences')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sand-100">
              {monthRows.map((r) => {
                const diff = r.worked - r.planned
                const isOpen = open === r.s.id
                return (
                  <Fragment key={r.s.id}>
                    <tr className="cursor-pointer hover:bg-sand-50" onClick={() => setOpen(isOpen ? null : r.s.id)}>
                      <td className="px-5 py-2.5 font-medium text-ink">
                        {isOpen ? '▾' : '▸'} {nameOf(r.s)}
                        {r.toFix > 0 && <span className="chip ms-2 bg-amber-50 text-amber-800 ring-amber-200">{t('clock.toFix', { count: r.toFix })}</span>}
                      </td>
                      <td className="px-3 py-2.5 text-end tabular-nums">{r.days}</td>
                      <td className="px-3 py-2.5 text-end font-semibold tabular-nums">{fmtDur(r.worked)}</td>
                      <td className="px-3 py-2.5 text-end text-stone-500 tabular-nums">{fmtDur(r.planned)}</td>
                      <td className={`px-3 py-2.5 text-end tabular-nums ${diff < -30 ? 'text-red-600' : diff > 30 ? 'text-zellige-700' : 'text-stone-500'}`}>
                        {diff >= 0 ? '+' : '−'}
                        {fmtDur(Math.abs(diff))}
                      </td>
                      <td className={`px-3 py-2.5 text-end tabular-nums ${r.late ? 'text-amber-700' : 'text-stone-400'}`}>{r.late}</td>
                      <td className={`px-5 py-2.5 text-end tabular-nums ${r.absent ? 'text-red-600' : 'text-stone-400'}`}>{r.absent}</td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={7} className="bg-sand-50 px-5 py-3">
                          {r.mine.length === 0 ? (
                            <p className="text-sm text-stone-500">{t('clock.noEntries')}</p>
                          ) : (
                            <ul className="divide-y divide-sand-200/70">
                              {r.mine.map((e) => (
                                <li key={e.id} className="flex flex-wrap items-center gap-3 py-1.5 text-sm">
                                  <span className="w-28 text-stone-600 first-letter:uppercase">{format(new Date(e.clock_in), 'EEE d MMM', { locale })}</span>
                                  <span className="tabular-nums">
                                    {localHM(e.clock_in)} → {e.clock_out ? localHM(e.clock_out) : '…'}
                                  </span>
                                  <span className="text-stone-500 tabular-nums">{fmtDur(entryMinutes(e, now))}</span>
                                  {e.source === 'manual' && <span className="chip bg-sand-100 text-stone-600 ring-sand-200">{t('clock.manual')}</span>}
                                  {e.in_device && <span className="text-xs text-stone-500">📱 {e.in_device}</span>}
                                  {e.in_distance_m != null && (
                                    <span
                                      className={`text-xs ${settings && e.in_distance_m > settings.radius_m ? 'font-medium text-red-600' : 'text-stone-500'}`}
                                    >
                                      📍 {e.in_distance_m} m{e.out_distance_m != null ? ` / ${e.out_distance_m} m` : ''}
                                    </span>
                                  )}
                                  {e.note && (
                                    <span className={`text-xs ${e.note.startsWith('Départ non pointé') ? 'font-medium text-amber-700' : 'text-stone-500'}`}>
                                      {e.note}
                                    </span>
                                  )}
                                  <span className="ms-auto flex gap-3 text-xs">
                                    <button
                                      className="text-brand-600 hover:underline"
                                      onClick={() =>
                                        setEdit({
                                          entry: e,
                                          inV: toLocalInput(e.clock_in),
                                          outV: e.clock_out ? toLocalInput(e.clock_out) : '',
                                          note: e.note?.startsWith('Départ non pointé') ? '' : (e.note ?? ''),
                                        })
                                      }
                                    >
                                      {t('common.edit')}
                                    </button>
                                    <button className="text-red-600 hover:underline" onClick={() => remove(e)}>
                                      {t('common.delete')}
                                    </button>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                          <button
                            className="mt-2 text-xs font-medium text-brand-600 hover:underline"
                            onClick={() => setEdit({ entry: { staff_id: r.s.id }, inV: `${today}T${r.s.shift_start.slice(0, 5)}`, outV: '', note: '' })}
                          >
                            + {t('clock.addManual')}
                          </button>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-sand-100 px-5 py-2 text-xs text-stone-500">
          {t('clock.monthHelp', { grace: LATE_GRACE })} {since && t('clock.sinceNote', { date: format(since, 'd MMMM yyyy HH:mm', { locale }) })}
        </p>
      </section>

      {invite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && setInvite(null)}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="section-title">📱 {t('clock.inviteTitle', { name: nameOf(invite.s) })}</h2>
            <p className="text-sm text-ink-soft">{t('clock.inviteHelp')}</p>
            <code className="block rounded-lg bg-sand-50 p-2 text-xs break-all text-ink-soft" dir="ltr">
              {invite.url}
            </code>
            <div className="flex flex-wrap gap-2">
              <button className="btn-ghost px-3 py-1.5 text-sm" onClick={() => navigator.clipboard.writeText(invite.url)}>
                🔗 {t('team.copyLink')}
              </button>
              <a
                className="btn border border-[#25D366] px-3 py-1.5 text-sm text-[#128C7E]"
                target="_blank"
                rel="noreferrer"
                href={whatsappLink(
                  devices[invite.s.id]?.phone ?? null,
                  t('clock.inviteWa', { name: (invite.s.first_name ?? invite.s.full_name).split(' ')[0], url: invite.url }),
                )}
              >
                💬 WhatsApp
              </a>
            </div>
            <p className="text-xs text-stone-500">{t('clock.inviteNote')}</p>
            <div className="flex justify-end">
              <button className="btn-primary" onClick={() => setInvite(null)}>
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {edit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && setEdit(null)}>
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="section-title">{edit.entry.id ? t('clock.editEntry') : t('clock.addManual')}</h2>
            <div>
              <label className="label">{t('clock.in')}</label>
              <input type="datetime-local" className="input" value={edit.inV} onChange={(e) => setEdit({ ...edit, inV: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('clock.out')}</label>
              <input type="datetime-local" className="input" value={edit.outV} onChange={(e) => setEdit({ ...edit, outV: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('clock.note')}</label>
              <input
                className="input"
                maxLength={300}
                value={edit.note}
                onChange={(e) => setEdit({ ...edit, note: e.target.value })}
                placeholder={t('clock.notePlaceholder')}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setEdit(null)}>
                {t('common.cancel')}
              </button>
              <button className="btn-primary" onClick={saveEdit}>
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
