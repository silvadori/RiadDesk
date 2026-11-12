import { addDays, differenceInCalendarDays, format, getDay, isWeekend, parseISO } from 'date-fns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../components/PageHeader'
import { ProGate } from '../components/ProGate'
import { useApp } from '../lib/AppContext'
import { dateLocale, iso } from '../lib/dates'
import { supabase } from '../lib/supabase'
import { DEFAULT_PRICING, type PricingSettings, type Reservation, type RoomRate } from '../lib/types'

const HORIZON = 60
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-zellige-500' : 'bg-sand-200'}`}
      aria-pressed={on}
    >
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'start-[22px]' : 'start-0.5'}`} />
    </button>
  )
}

export function Pricing() {
  return (
    <ProGate feature="pricing">
      <PricingInner />
    </ProGate>
  )
}

function PricingInner() {
  const { t, i18n } = useTranslation()
  const { property, rooms } = useApp()
  const [settings, setSettings] = useState<PricingSettings>(DEFAULT_PRICING)
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [rates, setRates] = useState<RoomRate[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const locale = dateLocale(i18n.language)
  const today = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  }, [])
  const days = useMemo(() => Array.from({ length: HORIZON }, (_, i) => addDays(today, i)), [today])

  const load = useCallback(async () => {
    if (!property) return
    const end = iso(addDays(today, HORIZON))
    const [s, r, rt] = await Promise.all([
      supabase.from('pricing_settings').select('settings').eq('property_id', property.id).maybeSingle(),
      supabase.from('reservations').select('*').eq('property_id', property.id).neq('status', 'cancelled').lt('check_in', end).gt('check_out', iso(today)),
      supabase.from('room_rates').select('*').in('room_id', rooms.map((x) => x.id)).gte('date', iso(today)).lt('date', end),
    ])
    if (s.data?.settings && Object.keys(s.data.settings).length) setSettings({ ...DEFAULT_PRICING, ...(s.data.settings as PricingSettings) })
    setReservations(r.data ?? [])
    setRates(rt.data ?? [])
  }, [property, rooms, today])

  useEffect(() => {
    load()
  }, [load])

  const busy = (roomId: string, d: Date) =>
    reservations.some((r) => r.room_id === roomId && parseISO(r.check_in) <= d && parseISO(r.check_out) > d)
  const occupancy = (d: Date) =>
    rooms.length ? (reservations.filter((r) => r.status !== 'blocked' && parseISO(r.check_in) <= d && parseISO(r.check_out) > d).length / rooms.length) * 100 : 0

  const current = (roomId: string, d: Date) => {
    const r = rates.find((x) => x.room_id === roomId && x.date === iso(d))
    return r ? Number(r.price_mad) : Number(rooms.find((x) => x.id === roomId)?.base_price_mad ?? 0)
  }

  const suggested = useCallback(
    (roomId: string, d: Date) => {
      const base = Number(rooms.find((x) => x.id === roomId)?.base_price_mad ?? 0)
      let pct = 0
      if (settings.weekend.enabled && settings.weekend.days.includes(getDay(d))) pct += settings.weekend.pct
      if (settings.lastMinute.enabled && differenceInCalendarDays(d, today) < settings.lastMinute.days && !busy(roomId, d)) pct += settings.lastMinute.pct
      if (settings.occupancy.enabled && occupancy(d) >= settings.occupancy.threshold) pct += settings.occupancy.pct
      for (const s of settings.seasons) if (s.start && s.end && iso(d) >= s.start && iso(d) <= s.end) pct += s.pct
      const raw = base * (1 + pct / 100)
      const clamped = Math.min(base * (settings.ceilingPct / 100), Math.max(base * (settings.floorPct / 100), raw))
      return Math.round(clamped / 10) * 10
    },
    [rooms, settings, reservations, today], // eslint: busy/occupancy dérivent de reservations
  )

  const changes = useMemo(
    () => rooms.flatMap((r) => days.filter((d) => suggested(r.id, d) !== current(r.id, d)).map((d) => ({ room_id: r.id, date: iso(d), price_mad: suggested(r.id, d) }))),
    [rooms, days, suggested, rates], // current dérive de rates
  )

  async function save() {
    if (!property) return
    const { error } = await supabase.from('pricing_settings').upsert({ property_id: property.id, settings })
    setMsg(error ? error.message : t('acc.saved'))
  }

  async function apply() {
    await save()
    for (let i = 0; i < changes.length; i += 500) {
      const { error } = await supabase.from('room_rates').upsert(changes.slice(i, i + 500))
      if (error) return setMsg(error.message)
    }
    setMsg(t('pricing.applied'))
    load()
  }

  const patch = <K extends keyof PricingSettings>(k: K, v: Partial<PricingSettings[K]>) => setSettings({ ...settings, [k]: { ...(settings[k] as object), ...v } })

  return (
    <div className="space-y-6">
      <PageHeader title={t('pricing.title')} subtitle={t('pricing.subtitle')} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div className="font-medium">{t('pricing.weekend')}</div>
              <div className="text-xs text-stone-500">{t('pricing.weekendHelp')}</div>
            </div>
            <Toggle on={settings.weekend.enabled} onChange={(v) => patch('weekend', { enabled: v })} />
          </div>
          <div className="flex flex-wrap gap-1">
            {WEEKDAYS.map((wd) => (
              <button
                key={wd}
                type="button"
                onClick={() =>
                  patch('weekend', { days: settings.weekend.days.includes(wd) ? settings.weekend.days.filter((x) => x !== wd) : [...settings.weekend.days, wd] })
                }
                className={`rounded-lg px-2 py-1 text-xs capitalize ${settings.weekend.days.includes(wd) ? 'bg-ink text-white' : 'bg-sand-100 text-stone-600'}`}
              >
                {format(addDays(new Date(2024, 0, 7), wd), 'EEE', { locale })}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            {t('pricing.pct')}
            <input className="input w-24" type="number" value={settings.weekend.pct} onChange={(e) => patch('weekend', { pct: Number(e.target.value) })} />
          </label>
        </div>

        <div className="card space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div className="font-medium">{t('pricing.lastMinute')}</div>
              <div className="text-xs text-stone-500">{t('pricing.lastMinuteHelp', { days: settings.lastMinute.days })}</div>
            </div>
            <Toggle on={settings.lastMinute.enabled} onChange={(v) => patch('lastMinute', { enabled: v })} />
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2 text-sm">
              {t('pricing.days')}
              <input className="input w-20" type="number" min={1} max={30} value={settings.lastMinute.days} onChange={(e) => patch('lastMinute', { days: Number(e.target.value) })} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              %
              <input className="input w-20" type="number" value={settings.lastMinute.pct} onChange={(e) => patch('lastMinute', { pct: Number(e.target.value) })} />
            </label>
          </div>
        </div>

        <div className="card space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div className="font-medium">{t('pricing.occupancy')}</div>
              <div className="text-xs text-stone-500">{t('pricing.occupancyHelp', { threshold: settings.occupancy.threshold })}</div>
            </div>
            <Toggle on={settings.occupancy.enabled} onChange={(v) => patch('occupancy', { enabled: v })} />
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2 text-sm">
              {t('pricing.threshold')}
              <input className="input w-20" type="number" min={0} max={100} value={settings.occupancy.threshold} onChange={(e) => patch('occupancy', { threshold: Number(e.target.value) })} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              %
              <input className="input w-20" type="number" value={settings.occupancy.pct} onChange={(e) => patch('occupancy', { pct: Number(e.target.value) })} />
            </label>
          </div>
        </div>
      </div>

      <div className="card space-y-3">
        <div className="font-medium">{t('pricing.seasons')}</div>
        {settings.seasons.map((s, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_150px_150px_100px_24px]">
            <input className="input" placeholder={t('pricing.seasonName')} value={s.name} onChange={(e) => setSettings({ ...settings, seasons: settings.seasons.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            <input className="input" type="date" value={s.start} onChange={(e) => setSettings({ ...settings, seasons: settings.seasons.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) })} />
            <input className="input" type="date" value={s.end} min={s.start} onChange={(e) => setSettings({ ...settings, seasons: settings.seasons.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) })} />
            <input className="input" type="number" value={s.pct} onChange={(e) => setSettings({ ...settings, seasons: settings.seasons.map((x, j) => (j === i ? { ...x, pct: Number(e.target.value) } : x)) })} />
            <button className="text-stone-400 hover:text-red-600" onClick={() => setSettings({ ...settings, seasons: settings.seasons.filter((_, j) => j !== i) })} aria-label="remove">
              ×
            </button>
          </div>
        ))}
        <button className="text-sm text-brand-600 hover:underline" onClick={() => setSettings({ ...settings, seasons: [...settings.seasons, { name: '', start: iso(today), end: iso(addDays(today, 7)), pct: 20 }] })}>
          {t('pricing.addSeason')}
        </button>
        <div className="flex flex-wrap gap-4 border-t border-sand-100 pt-3">
          <label className="flex items-center gap-2 text-sm">
            {t('pricing.floor')}
            <input className="input w-20" type="number" min={0} value={settings.floorPct} onChange={(e) => setSettings({ ...settings, floorPct: Number(e.target.value) })} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            {t('pricing.ceiling')}
            <input className="input w-20" type="number" min={100} value={settings.ceilingPct} onChange={(e) => setSettings({ ...settings, ceilingPct: Number(e.target.value) })} />
          </label>
          <button className="btn-ghost ms-auto" onClick={save}>
            {t('pricing.save')}
          </button>
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-xl font-semibold">{t('pricing.preview')}</h2>
          <span className="text-xs text-stone-500">
            <span className="me-1 inline-block h-2.5 w-2.5 rounded bg-brand-100 align-middle ring-1 ring-brand-500" /> {t('pricing.changed')}
          </span>
          {msg && <span className="text-sm text-zellige-700">{msg}</span>}
          <button className="btn-brand ms-auto" disabled={!changes.length} onClick={apply}>
            {t('pricing.apply', { count: changes.length })}
          </button>
        </div>
        <div className="overflow-x-auto rounded-2xl border border-sand-200 bg-white" tabIndex={0} role="region" aria-label={t('nav.pricing')} dir="ltr">
          <table className="text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-44 bg-white px-4 py-2 text-start font-medium text-stone-500">{t('nav.rooms')}</th>
                {days.map((d) => (
                  <th key={d.toISOString()} className={`min-w-14 px-1 py-2 font-medium ${isWeekend(d) ? 'bg-sand-50' : ''}`}>
                    <div className="text-[10px] text-stone-400 uppercase">{format(d, 'EEE', { locale })}</div>
                    <div>{format(d, 'd/M')}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rooms.map((r) => (
                <tr key={r.id} className="border-t border-sand-100">
                  <td className="sticky left-0 z-10 bg-white px-4 py-1.5 font-medium whitespace-nowrap">{r.name}</td>
                  {days.map((d) => {
                    const s = suggested(r.id, d)
                    const c = current(r.id, d)
                    const diff = s !== c
                    return (
                      <td key={d.toISOString()} className="p-0.5" title={`${t('pricing.current')} : ${c}`}>
                        <div className={`rounded-md py-1.5 text-center tabular-nums ${diff ? 'bg-brand-100 font-semibold text-brand-700 ring-1 ring-brand-500/40' : 'text-stone-500'} ${busy(r.id, d) ? 'opacity-50' : ''}`}>
                          {s}
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
