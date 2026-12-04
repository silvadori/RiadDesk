import { addDays, format, parseISO, subDays } from 'date-fns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader, Kpi } from '../components/PageHeader'
import { PoliceFiche } from '../components/PoliceFiche'
import { useApp } from '../lib/AppContext'
import { stayLabel } from '../lib/assign'
import { downloadCsv } from '../lib/csv'
import { dateLocale } from '../lib/dates'
import { supabase } from '../lib/supabase'
import type { Reservation, ReservationGuest, StdnDeclaration } from '../lib/types'

const DAY = 'yyyy-MM-dd'

/** Champs obligatoires du bulletin officiel (décret 2-15-865) vérifiés pour la déclaration */
const REQUIRED: { field: keyof ReservationGuest; labelKey: string }[] = [
  { field: 'last_name', labelKey: 'police.lastName' },
  { field: 'first_name', labelKey: 'police.firstName' },
  { field: 'gender', labelKey: 'police.gender' },
  { field: 'nationality', labelKey: 'police.nationality' },
  { field: 'birth_date', labelKey: 'police.birthDate' },
  { field: 'residence_country', labelKey: 'police.residenceCountry' },
  { field: 'id_number', labelKey: 'police.idNumber' },
]

type GuestStatus = 'verified' | 'complete' | 'incomplete'

function missingFields(g: ReservationGuest): string[] {
  return REQUIRED.filter(({ field }) => {
    const v = g[field]
    return v == null || (typeof v === 'string' && v.trim() === '')
  }).map(({ labelKey }) => labelKey)
}

function guestStatus(g: ReservationGuest): GuestStatus {
  if (missingFields(g).length) return 'incomplete'
  return g.verified ? 'verified' : 'complete'
}

interface DayEntry {
  reservation: Reservation
  guests: ReservationGuest[]
}

export function StdnDeclarations() {
  const { t, i18n } = useTranslation()
  const { property, rooms, categories, session } = useApp()
  const [date, setDate] = useState(() => format(new Date(), DAY))
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [guestsByRes, setGuestsByRes] = useState<Record<string, ReservationGuest[]>>({})
  const [declaration, setDeclaration] = useState<StdnDeclaration | null>(null)
  const [history, setHistory] = useState<{ day: string; arrivals: number; departures: number; nights: number; declaration: StdnDeclaration | null }[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [policeFor, setPoliceFor] = useState<Reservation | null>(null)

  const roomName = useCallback((r: Reservation) => stayLabel(r, rooms, categories, t('assign.toAssign')), [rooms, categories, t])
  const locale = dateLocale(i18n.language)
  const fmtDay = (d: string) => format(parseISO(d), 'EEEE d MMMM yyyy', { locale })

  const loadDay = useCallback(async () => {
    if (!property) return
    setLoading(true)
    setError(null)
    // réservations présentes ce jour-là (arrivées, départs et nuitées)
    const { data: res, error: resErr } = await supabase
      .from('reservations')
      .select('*')
      .eq('property_id', property.id)
      .not('status', 'in', '("cancelled","blocked")')
      .lte('check_in', date)
      .gte('check_out', date)
      .order('check_in')
      .limit(300)
    if (resErr) setError(resErr.message)
    const rows = (res ?? []) as Reservation[]
    setReservations(rows)
    const ids = rows.map((r) => r.id)
    if (ids.length) {
      const { data: gs } = await supabase.from('reservation_guests').select('*').in('reservation_id', ids).order('position')
      const map: Record<string, ReservationGuest[]> = {}
      for (const g of (gs ?? []) as ReservationGuest[]) (map[g.reservation_id] ??= []).push(g)
      setGuestsByRes(map)
    } else {
      setGuestsByRes({})
    }
    const { data: decl } = await supabase
      .from('stdn_declarations')
      .select('*')
      .eq('property_id', property.id)
      .eq('declaration_date', date)
      .maybeSingle()
    setDeclaration((decl as StdnDeclaration | null) ?? null)
    setLoading(false)
  }, [property, date])

  const loadHistory = useCallback(async () => {
    if (!property) return
    const today = format(new Date(), DAY)
    const from = format(subDays(new Date(), 29), DAY)
    const [{ data: res }, { data: decls }] = await Promise.all([
      supabase
        .from('reservations')
        .select('id, check_in, check_out')
        .eq('property_id', property.id)
        .not('status', 'in', '("cancelled","blocked")')
        .lte('check_in', today)
        .gte('check_out', from)
        .limit(1000),
      supabase.from('stdn_declarations').select('*').eq('property_id', property.id).gte('declaration_date', from).lte('declaration_date', today),
    ])
    const declByDay = new Map(((decls ?? []) as StdnDeclaration[]).map((d) => [d.declaration_date, d]))
    const days: typeof history = []
    for (let i = 0; i < 30; i++) {
      const day = format(subDays(new Date(), i), DAY)
      const rows = (res ?? []) as Pick<Reservation, 'check_in' | 'check_out'>[]
      const arrivals = rows.filter((r) => r.check_in === day).length
      const departures = rows.filter((r) => r.check_out === day).length
      const nights = rows.filter((r) => r.check_in <= day && r.check_out > day).length
      if (arrivals + departures + nights > 0) days.push({ day, arrivals, departures, nights, declaration: declByDay.get(day) ?? null })
    }
    setHistory(days)
  }, [property])

  useEffect(() => {
    loadDay()
  }, [loadDay])

  useEffect(() => {
    loadHistory()
  }, [loadHistory])

  const { arrivals, departures, nights, allEntries, incompleteCount, totalGuests } = useMemo(() => {
    const entry = (r: Reservation): DayEntry => ({ reservation: r, guests: guestsByRes[r.id] ?? [] })
    const arrivals = reservations.filter((r) => r.check_in === date).map(entry)
    const departures = reservations.filter((r) => r.check_out === date).map(entry)
    const nights = reservations.filter((r) => r.check_in <= date && r.check_out > date).map(entry)
    const seen = new Set<string>()
    const allEntries: DayEntry[] = []
    for (const e of [...arrivals, ...departures, ...nights]) {
      if (!seen.has(e.reservation.id)) {
        seen.add(e.reservation.id)
        allEntries.push(e)
      }
    }
    const incompleteCount = allEntries.reduce(
      (n, e) => n + (e.guests.length === 0 ? 1 : e.guests.filter((g) => guestStatus(g) === 'incomplete').length),
      0,
    )
    const totalGuests = [...nights, ...departures].reduce((n, e) => n + (e.guests.length || e.reservation.guests || 0), 0)
    return { arrivals, departures, nights, allEntries, incompleteCount, totalGuests }
  }, [reservations, guestsByRes, date])

  const markDeclared = async () => {
    if (!property || !session) return
    setSaving(true)
    setError(null)
    const { data, error: err } = await supabase
      .from('stdn_declarations')
      .upsert(
        {
          property_id: property.id,
          declaration_date: date,
          declared_at: new Date().toISOString(),
          declared_by: session.user.id,
          guests_count: totalGuests,
        },
        { onConflict: 'property_id,declaration_date' },
      )
      .select('*')
      .single()
    setSaving(false)
    if (err) setError(err.message)
    else {
      setDeclaration(data as StdnDeclaration)
      loadHistory()
    }
  }

  const exportCsv = () => {
    const kindLabel = (e: DayEntry) =>
      e.reservation.check_in === date ? t('stdn.arrivals') : e.reservation.check_out === date ? t('stdn.departures') : t('stdn.nights')
    const statusLabel = (g: ReservationGuest) => t(`stdn.status_${guestStatus(g)}`)
    const rows: (string | number | null)[][] = [
      [
        t('stdn.csvKind'),
        t('police.lastName'),
        t('police.firstName'),
        t('police.room'),
        t('police.gender'),
        t('police.nationality'),
        t('police.birthDate'),
        t('police.birthPlace'),
        t('police.residenceCountry'),
        t('police.homeAddress'),
        t('police.profession'),
        t('police.idType'),
        t('police.idNumber'),
        t('police.idIssuedDate'),
        t('police.idIssuedPlace'),
        t('police.childrenCount'),
        t('police.arrival'),
        t('police.departure'),
        t('stdn.csvStatus'),
      ],
    ]
    for (const e of allEntries) {
      const r = e.reservation
      if (!e.guests.length) {
        rows.push([kindLabel(e), r.guest_name, '', roomName(r), '', r.nationality, '', '', '', '', '', '', r.id_document, '', '', '', r.check_in, r.check_out, t('stdn.noIdentity')])
        continue
      }
      for (const g of e.guests) {
        rows.push([
          kindLabel(e),
          g.last_name,
          g.first_name,
          roomName(r),
          g.gender ? t(`police.gender${g.gender}`) : '',
          g.nationality,
          g.birth_date,
          g.birth_place,
          g.residence_country ?? '',
          g.home_address,
          g.profession,
          t(`police.id_${g.id_type}`),
          g.id_number,
          g.id_issued_date,
          g.id_issued_place,
          g.children_count ?? '',
          r.check_in,
          r.check_out,
          statusLabel(g),
        ])
      }
    }
    downloadCsv(`stdn-${date}.csv`, rows)
  }

  const statusChip = (g: ReservationGuest) => {
    const s = guestStatus(g)
    const cls =
      s === 'verified' ? 'bg-emerald-100 text-emerald-800' : s === 'complete' ? 'bg-brand-100 text-brand-800' : 'bg-red-100 text-red-800'
    return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cls}`}>{t(`stdn.status_${s}`)}</span>
  }

  const guestRows = (entries: DayEntry[]) => (
    <div className="divide-y divide-sand-100">
      {entries.map((e) => {
        const r = e.reservation
        if (!e.guests.length) {
          return (
            <div key={r.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="font-medium text-ink">{r.guest_name}</span>
              <span className="text-sm text-stone-500">{roomName(r)}</span>
              <span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-800">{t('stdn.noIdentity')}</span>
              <button className="btn-ghost ms-auto print:hidden" onClick={() => setPoliceFor(r)}>
                🪪 {t('stdn.openFiche')}
              </button>
            </div>
          )
        }
        return e.guests.map((g) => {
          const missing = missingFields(g)
          return (
            <div key={g.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="font-medium text-ink">
                {g.last_name} {g.first_name}
              </span>
              <span className="text-sm text-stone-500">{roomName(r)}</span>
              <span className="text-sm text-stone-500">{g.nationality ?? '—'}</span>
              <span className="text-sm text-stone-500">
                {t(`police.id_${g.id_type}`)} {g.id_number ?? '—'}
              </span>
              <span className="text-xs text-stone-400">
                {format(parseISO(r.check_in), 'dd/MM')} → {format(parseISO(r.check_out), 'dd/MM')}
              </span>
              {statusChip(g)}
              {missing.length > 0 && (
                <span className="w-full text-xs text-red-700">
                  ⚠ {t('stdn.missing')}: {missing.map((k) => t(k)).join(', ')}
                </span>
              )}
              <button className="btn-ghost ms-auto print:hidden" onClick={() => setPoliceFor(r)}>
                🪪 {t('stdn.openFiche')}
              </button>
            </div>
          )
        })
      })}
      {!entries.length && <p className="py-3 text-sm text-stone-400">{t('stdn.emptyList')}</p>}
    </div>
  )

  const section = (title: string, entries: DayEntry[]) => (
    <section className="card">
      <h2 className="mb-1 font-display text-lg font-semibold">
        {title} <span className="text-sm font-normal text-stone-400">({entries.reduce((n, e) => n + (e.guests.length || 1), 0)})</span>
      </h2>
      {guestRows(entries)}
    </section>
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('stdn.title')}
        subtitle={t('stdn.subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button className="btn-ghost" onClick={() => setDate(format(subDays(parseISO(date), 1), DAY))} aria-label={t('stdn.prevDay')}>
              ←
            </button>
            <input className="input w-auto" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <button className="btn-ghost" onClick={() => setDate(format(addDays(parseISO(date), 1), DAY))} aria-label={t('stdn.nextDay')}>
              →
            </button>
            <button className="btn-ghost" onClick={() => setDate(format(new Date(), DAY))}>
              {t('stdn.today')}
            </button>
          </div>
        }
      />

      {/* En-tête visible uniquement à l'impression */}
      <div className="hidden print:block">
        <h1 className="text-xl font-bold">
          {t('stdn.printTitle')} — {property?.name}
        </h1>
        <p className="text-sm capitalize">{fmtDay(date)}</p>
      </div>

      <p className="text-sm text-stone-500 capitalize print:hidden">{fmtDay(date)}</p>

      {declaration ? (
        <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800 ring-1 ring-emerald-200">
          ✓ {t('stdn.declaredOn', { date: format(parseISO(declaration.declared_at), 'dd/MM/yyyy HH:mm') })}
          {declaration.declared_by === session?.user.id ? ` · ${t('stdn.byYou')}` : ''} · {t('stdn.guestsDeclared', { count: declaration.guests_count })}
        </p>
      ) : (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-200">
          ⏰ {t('stdn.toDeclare')}
          {incompleteCount > 0 ? ` · ${t('stdn.incompleteWarning', { count: incompleteCount })}` : ''}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={t('stdn.arrivals')} value={arrivals.reduce((n, e) => n + (e.guests.length || 1), 0)} />
        <Kpi label={t('stdn.departures')} value={departures.reduce((n, e) => n + (e.guests.length || 1), 0)} />
        <Kpi label={t('stdn.nights')} value={nights.reduce((n, e) => n + (e.guests.length || 1), 0)} />
        <Kpi label={t('stdn.incomplete')} value={incompleteCount} tone={incompleteCount ? 'danger' : 'default'} />
      </div>

      <div className="flex flex-wrap gap-2 print:hidden">
        <button className="btn-primary" onClick={markDeclared} disabled={saving || loading}>
          ✓ {declaration ? t('stdn.redeclare') : t('stdn.markDeclared')}
        </button>
        <button className="btn-ghost" onClick={exportCsv} disabled={loading || !allEntries.length}>
          ⬇ {t('stdn.exportCsv')}
        </button>
        <button className="btn-ghost" onClick={() => window.print()} disabled={loading}>
          🖨 {t('stdn.print')}
        </button>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p>}

      {loading ? (
        <div className="py-8 text-center text-sm text-stone-400">{t('common.loading')}</div>
      ) : (
        <>
          {section(t('stdn.arrivals'), arrivals)}
          {section(t('stdn.departures'), departures)}
          {section(t('stdn.nights'), nights)}
        </>
      )}

      <section className="card print:hidden">
        <h2 className="mb-2 font-display text-lg font-semibold">{t('stdn.history')}</h2>
        <div className="divide-y divide-sand-100">
          {history.map((h) => (
            <button key={h.day} className="flex w-full flex-wrap items-center gap-2 py-2.5 text-start hover:bg-sand-50" onClick={() => setDate(h.day)}>
              <span className={`font-medium capitalize ${h.day === date ? 'text-brand-700' : 'text-ink'}`}>{fmtDay(h.day)}</span>
              <span className="text-xs text-stone-500">
                {t('stdn.historyCounts', { arrivals: h.arrivals, departures: h.departures, nights: h.nights })}
              </span>
              {h.declaration ? (
                <span className="ms-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                  ✓ {t('stdn.declaredOn', { date: format(parseISO(h.declaration.declared_at), 'dd/MM HH:mm') })}
                </span>
              ) : (
                <span className="ms-auto rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">{t('stdn.toDeclareShort')}</span>
              )}
            </button>
          ))}
          {!history.length && <p className="py-3 text-sm text-stone-400">{t('stdn.historyEmpty')}</p>}
        </div>
      </section>

      {policeFor && (
        <PoliceFiche
          reservation={policeFor}
          onClose={() => {
            setPoliceFor(null)
            loadDay()
          }}
        />
      )}
    </div>
  )
}
