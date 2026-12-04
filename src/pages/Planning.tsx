import { addDays, addMonths, differenceInCalendarDays, eachDayOfInterval, endOfMonth, format, isSameDay, isWeekend, parseISO, startOfMonth } from 'date-fns'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { Modal } from '../components/Modal'
import { PageHeader } from '../components/PageHeader'
import { ReservationForm, type ReservationDraft } from '../components/ReservationForm'
import { SheetSyncModal } from '../components/SheetSyncModal'
import { useApp } from '../lib/AppContext'
import { dateLocale, iso } from '../lib/dates'
import { friendlyError } from '../lib/errors'
import { confirmDialog } from '../lib/dialog'
import { supabase } from '../lib/supabase'
import { SOURCE_CHIPS, SOURCE_COLORS, SOURCES, type Reservation, type RoomRate } from '../lib/types'

/** Petites icônes de canal affichées devant le nom du voyageur (style des logos officiels) */
function SourceIcon({ source }: { source: Reservation['source'] }) {
  const base = 'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] text-[9px] font-bold leading-none'
  switch (source) {
    case 'booking':
      return (
        <span className={`${base} bg-white text-[#003b95]`} aria-hidden>
          B.
        </span>
      )
    case 'expedia':
      return (
        <span className={`${base} bg-[#141d38]`} aria-hidden>
          <svg viewBox="0 0 24 24" className="h-3 w-3" fill="#ffc72c" aria-hidden>
            <path d="M22 2 11 13" stroke="#ffc72c" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M22 2 15 22l-4-9-9-4Z" />
          </svg>
        </span>
      )
    case 'direct':
      return (
        <span className={`${base} bg-white/25 text-white`} aria-hidden>
          ★
        </span>
      )
    case 'agency':
      return (
        <span className={`${base} bg-white/25 text-white`} aria-hidden>
          A
        </span>
      )
    default:
      return (
        <span className={`${base} bg-white/25 text-white`} aria-hidden>
          •
        </span>
      )
  }
}

const LABEL = 200
type View = '7' | '14' | 'month'
const VIEWS: View[] = ['7', '14', 'month']
/** largeur d'une nuit selon la vue */
const COLS: Record<View, number> = { '7': 120, '14': 76, month: 46 }

/** Déplacement d'un séjour par glisser-déposer */
interface Move {
  r: Reservation
  /** décalage entre le jour saisi et le jour d'arrivée */
  grab: number
  roomId: string
  i: number
  moved: boolean
}

interface Selection {
  roomId: string
  anchor: number
  end: number
}

export function Planning() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { property, rooms, categories, can } = useApp()
  const [start, setStart] = useState(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  })
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [rates, setRates] = useState<RoomRate[]>([])
  const [sel, setSel] = useState<Selection | null>(null)
  // ref : le relâchement de souris peut arriver avant le re-rendu
  const dragging = useRef(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [priceOpen, setPriceOpen] = useState(false)
  const [price, setPrice] = useState('')
  const [editing, setEditing] = useState<ReservationDraft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [view, setViewState] = useState<View>(() =>
    VIEWS.includes(localStorage.getItem('planningView') as View) ? (localStorage.getItem('planningView') as View) : '14',
  )
  const [move, setMove] = useState<Move | null>(null)
  const moveRef = useRef<Move | null>(null)
  moveRef.current = move
  const finishRef = useRef<(m: Move) => void>(() => undefined)

  const locale = dateLocale(i18n.language)
  const days = useMemo(() => eachDayOfInterval({ start, end: view === 'month' ? endOfMonth(start) : addDays(start, Number(view) - 1) }), [start, view])
  const DAYS = days.length
  // largeur d'une nuit : minimum selon la vue, étirée pour remplir toute la largeur disponible
  const gridRef = useRef<HTMLDivElement>(null)
  const [gridWidth, setGridWidth] = useState(0)
  useEffect(() => {
    const el = gridRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setGridWidth(Math.floor(e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [rooms.length]) // la grille n'existe qu'une fois les chambres chargées
  const COL = Math.max(COLS[view], Math.floor((gridWidth - LABEL) / DAYS))
  const end = addDays(start, DAYS)

  function setView(v: View) {
    localStorage.setItem('planningView', v)
    setViewState(v)
    if (v === 'month') return setStart(startOfMonth(start))
    // retour en 7 / 14 jours depuis le mois : on repart d'aujourd'hui si on regardait le mois en cours
    if (view === 'month') {
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      if (today >= start && today <= endOfMonth(start)) setStart(today)
    }
  }

  const load = useCallback(async () => {
    if (!property) return
    const [res, rt] = await Promise.all([
      supabase.from('reservations').select('*').eq('property_id', property.id).neq('status', 'cancelled').lt('check_in', iso(end)).gt('check_out', iso(start)),
      supabase
        .from('room_rates')
        .select('*')
        .in(
          'room_id',
          rooms.map((r) => r.id),
        )
        .gte('date', iso(start))
        .lt('date', iso(end)),
    ])
    setReservations(res.data ?? [])
    setRates(rt.data ?? [])
  }, [property, rooms, start, DAYS]) // end dérive de start et de la vue

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSel(null)
        setMenuOpen(false)
        dragging.current = false
        setMove(null)
      }
    }
    const onUp = () => {
      if (dragging.current) {
        dragging.current = false
        setMenuOpen(true)
      }
      if (moveRef.current) finishRef.current(moveRef.current)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mouseup', onUp)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const priceFor = (roomId: string, day: Date) => {
    const r = rates.find((x) => x.room_id === roomId && x.date === iso(day))
    if (r) return { value: Number(r.price_mad), custom: true }
    return { value: Number(rooms.find((x) => x.id === roomId)?.base_price_mad ?? 0), custom: false }
  }

  const occupiedOn = (day: Date) => reservations.filter((r) => r.status !== 'blocked' && parseISO(r.check_in) <= day && parseISO(r.check_out) > day).length

  const range = sel ? [Math.min(sel.anchor, sel.end), Math.max(sel.anchor, sel.end)] : null
  const selRoom = rooms.find((r) => r.id === sel?.roomId)
  const nights = range ? range[1] - range[0] + 1 : 0

  function startSel(roomId: string, i: number) {
    setError(null)
    setMenuOpen(false)
    setSel({ roomId, anchor: i, end: i })
    dragging.current = true
  }

  function extendSel(roomId: string, i: number) {
    if (dragging.current) setSel((cur) => (cur && cur.roomId === roomId ? { ...cur, end: i } : cur))
  }

  /** Relâchement : clic simple = ouvrir la réservation ; déplacement = confirmer puis enregistrer */
  async function finishMove(m: Move) {
    setMove(null)
    if (!m.moved) return setEditing(m.r)
    const nights = differenceInCalendarDays(parseISO(m.r.check_out), parseISO(m.r.check_in))
    const newIn = addDays(start, m.i - m.grab)
    const newOut = addDays(newIn, nights)
    if (m.roomId === m.r.room_id && iso(newIn) === m.r.check_in) return
    const room = rooms.find((x) => x.id === m.roomId)?.name ?? ''
    const label = m.r.status === 'blocked' ? m.r.notes || t('planning.closed') : m.r.guest_name || t(`source.${m.r.source}`)
    const ok = await confirmDialog(
      t('planning.moveConfirm', {
        guest: label,
        room,
        from: format(newIn, 'EEEE d MMM', { locale }),
        to: format(newOut, 'EEEE d MMM', { locale }),
        count: nights,
      }),
      { okLabel: t('planning.moveOk') },
    )
    if (!ok) return
    const { error } = await supabase
      .from('reservations')
      .update({ room_id: m.roomId, check_in: iso(newIn), check_out: iso(newOut) })
      .eq('id', m.r.id)
    if (error) return setError(friendlyError(error))
    setError(null)
    load()
  }

  finishRef.current = finishMove

  async function closeToSale() {
    if (!property || !sel || !range) return
    const { error } = await supabase.from('reservations').insert({
      property_id: property.id,
      room_id: sel.roomId,
      status: 'blocked',
      source: 'direct',
      check_in: iso(days[range[0]]),
      check_out: iso(addDays(days[range[1]], 1)),
    })
    if (error) return setError(friendlyError(error))
    setSel(null)
    setMenuOpen(false)
    load()
  }

  async function applyPrice() {
    if (!sel || !range) return
    const value = Number(price)
    if (!(value >= 0)) return
    const rows = days.slice(range[0], range[1] + 1).map((d) => ({ room_id: sel.roomId, date: iso(d), price_mad: value }))
    const { error } = await supabase.from('room_rates').upsert(rows)
    if (error) return setError(error.message)
    setPriceOpen(false)
    setSel(null)
    setMenuOpen(false)
    load()
  }

  if (!rooms.length) {
    return (
      <div className="card text-center">
        <p className="mb-3 text-stone-600">{t('calendar.noRooms')}</p>
        <Link to="/rooms" className="btn-primary">
          {t('nav.rooms')}
        </Link>
      </div>
    )
  }

  const stays = reservations.filter((r) => r.status !== 'blocked').length
  // réservations par catégorie, sans chambre : une rangée par catégorie en haut du planning
  const unassigned = reservations.filter((r) => !r.room_id && r.status !== 'blocked')
  const unassignedRows = [
    ...categories
      .map((c) => ({ key: c.id, label: `${t('assign.toAssign')} — ${c.name}`, list: unassigned.filter((r) => r.category_id === c.id) }))
      .filter((row) => row.list.length),
    ...(unassigned.some((r) => !r.category_id)
      ? [{ key: 'none', label: t('assign.toAssign'), list: unassigned.filter((r) => !r.category_id) }]
      : []),
  ]
  const rtl = i18n.dir() === 'rtl'
  const navBtn = 'px-3 py-2 text-sm text-stone-600 hover:bg-sand-50 hover:text-ink'

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          view === 'month'
            ? format(start, 'MMMM yyyy', { locale }).replace(/^./, (c) => c.toUpperCase())
            : `${format(start, 'd MMM', { locale })} → ${format(addDays(start, DAYS - 1), 'd MMM yyyy', { locale })}`
        }
        subtitle={`${property?.name} · ${t('planning.stays', { count: stays })} · ${t('planning.tagline')}`}
        actions={
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => setSheetOpen(true)}>
              <span className="inline-block h-3 w-3 rounded-sm bg-[#0f9d58]" /> Google Sheet
            </button>
            {can('bookings_create') && (
              <button className="btn-primary" onClick={() => setEditing({})}>
                + {t('planning.book')}
              </button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex overflow-hidden rounded-xl border border-sand-200 bg-white" dir="ltr">
          <button className={navBtn} onClick={() => setStart(view === 'month' ? addMonths(start, rtl ? 1 : -1) : addDays(start, rtl ? DAYS : -DAYS))}>
            «
          </button>
          {view !== 'month' && (
            <button className={`${navBtn} border-s border-sand-200`} onClick={() => setStart(addDays(start, rtl ? 7 : -7))}>
              ‹ 7 j
            </button>
          )}
          <button
            className={`${navBtn} border-s border-sand-200 font-medium text-ink`}
            onClick={() => {
              const d = new Date()
              d.setHours(0, 0, 0, 0)
              setStart(view === 'month' ? startOfMonth(d) : d)
            }}
          >
            {t('calendar.today')}
          </button>
          {view !== 'month' && (
            <button className={`${navBtn} border-s border-sand-200`} onClick={() => setStart(addDays(start, rtl ? -7 : 7))}>
              7 j ›
            </button>
          )}
          <button
            className={`${navBtn} border-s border-sand-200`}
            onClick={() => setStart(view === 'month' ? addMonths(start, rtl ? -1 : 1) : addDays(start, rtl ? -DAYS : DAYS))}
          >
            »
          </button>
        </div>
        <input
          type="date"
          className="input w-auto"
          value={iso(start)}
          onChange={(e) => e.target.value && setStart(view === 'month' ? startOfMonth(parseISO(e.target.value)) : parseISO(e.target.value))}
        />
        {/* choix de la vue */}
        <div className="ms-auto flex rounded-xl border border-sand-200 bg-white p-1">
          {VIEWS.map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`rounded-lg px-3 py-1.5 text-sm ${view === v ? 'bg-ink text-sand-100' : 'text-stone-600 hover:text-ink'}`}
            >
              {t(`planning.view_${v}`)}
            </button>
          ))}
        </div>
      </div>

      <div ref={gridRef} className="overflow-x-auto rounded-2xl border border-sand-200 bg-white select-none" dir="ltr">
        <div style={{ width: LABEL + DAYS * COL }}>
          {/* En-tête des jours */}
          <div className="flex border-b border-sand-200">
            <div className="eyebrow sticky left-0 z-20 flex shrink-0 items-end bg-white px-4 pb-3" style={{ width: LABEL }}>
              {t('nav.rooms')}
            </div>
            {days.map((d) => {
              const today = isSameDay(d, new Date())
              return (
                <div
                  key={d.toISOString()}
                  style={{ width: COL }}
                  className={`shrink-0 border-s border-sand-100 py-2 text-center ${isWeekend(d) ? 'bg-sand-50' : ''}`}
                >
                  <div className="text-[10px] font-medium tracking-wider text-stone-400 uppercase">
                    {format(d, view === 'month' ? 'EEEEE' : 'EEE', { locale })}
                  </div>
                  <div
                    className={`mx-auto mt-0.5 flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${
                      today ? 'bg-brand-500 text-white' : ''
                    }`}
                  >
                    {format(d, 'd')}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Rangées « À attribuer » : réservations par catégorie, sans chambre précise */}
          {unassignedRows.map((row) => (
            <div key={row.key} className="relative flex h-16 border-b border-amber-200 bg-amber-50/60">
              <div className="sticky left-0 z-20 flex shrink-0 flex-col justify-center border-e border-amber-200 bg-amber-50 px-4" style={{ width: LABEL }}>
                <div className="line-clamp-2 text-sm leading-tight font-semibold text-amber-800">{row.label}</div>
                <div className="text-[11px] text-amber-600">{t('assign.pendingCount')}: {row.list.length}</div>
              </div>
              {days.map((d) => (
                <div key={d.toISOString()} style={{ width: COL }} className="shrink-0 border-s border-amber-100" />
              ))}
              {row.list.map((r) => {
                const ci = parseISO(r.check_in)
                const co = parseISO(r.check_out)
                const s = Math.max(0, differenceInCalendarDays(ci, start))
                const e = Math.min(DAYS, differenceInCalendarDays(co, start))
                const startsHere = differenceInCalendarDays(ci, start) >= 0
                const endsHere = differenceInCalendarDays(co, start) <= DAYS
                const left = LABEL + s * COL + (startsHere ? COL / 2 : 0)
                const right = LABEL + e * COL + (endsHere ? COL / 2 : 0)
                const width = Math.min(right, LABEL + DAYS * COL) - left - 3
                if (width <= 0) return null
                return (
                  <button
                    key={r.id}
                    onClick={() => navigate('/attribution')}
                    style={{ left, width }}
                    className={`absolute top-2.5 z-10 h-8 cursor-pointer truncate rounded-lg border-2 border-dashed border-amber-500 bg-amber-100 px-2.5 text-start text-xs font-semibold text-amber-800 shadow-sm transition hover:bg-amber-200 ${r.status === 'pending' ? 'opacity-70' : ''} ${startsHere ? '' : 'rounded-s-none'} ${endsHere ? '' : 'rounded-e-none'}`}
                    title={`${r.guest_name} · ${t('assign.toAssign')}`}
                  >
                    <span className="flex items-center gap-1.5">
                      <SourceIcon source={r.source} />
                      <span className="truncate">{r.guest_name || t(`source.${r.source}`)}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          ))}

          {/* Lignes chambres */}
          {rooms.map((room) => (
            <div key={room.id} className="relative flex h-16 border-b border-sand-100 last:border-b-0">
              <div className="sticky left-0 z-20 flex shrink-0 flex-col justify-center border-e border-sand-100 bg-white px-4" style={{ width: LABEL }}>
                <div className="line-clamp-2 text-sm leading-tight font-medium">{room.name}</div>
                <div className="text-[11px] text-stone-400">
                  {Number(room.base_price_mad)} MAD {t('planning.perNight')}
                </div>
              </div>
              {days.map((d, i) => {
                const p = priceFor(room.id, d)
                const inSel = sel?.roomId === room.id && range && i >= range[0] && i <= range[1]
                return (
                  <div
                    key={d.toISOString()}
                    style={{ width: COL }}
                    onMouseDown={(e) => {
                      e.preventDefault()
                      startSel(room.id, i)
                    }}
                    onMouseEnter={() => {
                      extendSel(room.id, i)
                      if (moveRef.current) setMove((m) => (m && (m.roomId !== room.id || m.i !== i) ? { ...m, roomId: room.id, i, moved: true } : m))
                    }}
                    onMouseUp={() => {
                      if (dragging.current) {
                        dragging.current = false
                        setMenuOpen(true)
                      }
                    }}
                    className={`relative shrink-0 cursor-cell border-s border-sand-100 transition-colors ${
                      inSel ? 'bg-brand-100' : isWeekend(d) ? 'bg-sand-50 hover:bg-brand-50' : 'hover:bg-brand-50'
                    }`}
                  >
                    {COL >= 60 && (
                      <span className={`absolute right-1.5 bottom-1 text-[10px] tabular-nums ${p.custom ? 'font-semibold text-brand-600' : 'text-stone-400'}`}>
                        {p.value}
                      </span>
                    )}
                  </div>
                )
              })}

              {reservations
                .filter((r) => r.room_id === room.id)
                .map((r) => {
                  const ci = parseISO(r.check_in)
                  const co = parseISO(r.check_out)
                  const s = Math.max(0, differenceInCalendarDays(ci, start))
                  const e = Math.min(DAYS, differenceInCalendarDays(co, start))
                  const startsHere = differenceInCalendarDays(ci, start) >= 0
                  const endsHere = differenceInCalendarDays(co, start) <= DAYS
                  const left = LABEL + s * COL + (startsHere ? COL / 2 : 0)
                  const right = LABEL + e * COL + (endsHere ? COL / 2 : 0)
                  const width = Math.min(right, LABEL + DAYS * COL) - left - 3
                  if (width <= 0) return null
                  const blocked = r.status === 'blocked'
                  return (
                    <button
                      key={r.id}
                      onMouseDown={(ev) => {
                        ev.stopPropagation()
                        ev.preventDefault()
                        // jour saisi sous le curseur, pour garder le même point d'accroche pendant le déplacement
                        const row = (ev.currentTarget.parentElement as HTMLElement).getBoundingClientRect()
                        const i = Math.max(0, Math.min(DAYS - 1, Math.floor((ev.clientX - row.left - LABEL) / COL)))
                        setMove({ r, grab: i - differenceInCalendarDays(ci, start), roomId: room.id, i, moved: false })
                      }}
                      onKeyDown={(ev) => ev.key === 'Enter' && setEditing(r)}
                      style={{ left, width }}
                      className={`absolute top-2.5 z-10 h-8 cursor-grab truncate rounded-lg px-2.5 text-start text-xs font-medium shadow-sm transition hover:brightness-110 ${move ? 'pointer-events-none' : ''} ${move?.r.id === r.id && move.moved ? 'opacity-30' : ''} ${
                        blocked
                          ? 'bg-[repeating-linear-gradient(135deg,#e7dccb,#e7dccb_6px,#f3ede3_6px,#f3ede3_12px)] text-stone-600'
                          : `${SOURCE_COLORS[r.source]} text-white`
                      } ${r.status === 'pending' ? 'opacity-60' : ''} ${startsHere ? '' : 'rounded-s-none'} ${endsHere ? '' : 'rounded-e-none'}`}
                      title={`${r.guest_name} · ${t(`source.${r.source}`)}`}
                    >
                      <span className="flex items-center gap-1.5">
                        {!blocked && <SourceIcon source={r.source} />}
                        <span className="truncate">
                          {blocked ? r.notes || t('planning.closed') : r.guest_name || t(`source.${r.source}`)}
                        </span>
                      </span>
                    </button>
                  )
                })}

              {/* aperçu de l'emplacement pendant le déplacement */}
              {move?.moved &&
                move.roomId === room.id &&
                (() => {
                  const nights = differenceInCalendarDays(parseISO(move.r.check_out), parseISO(move.r.check_in))
                  const s0 = move.i - move.grab
                  const left = LABEL + Math.max(0, s0) * COL + (s0 >= 0 ? COL / 2 : 0)
                  const right = Math.min(LABEL + (s0 + nights) * COL + COL / 2, LABEL + DAYS * COL)
                  return right - left > 4 ? (
                    <div
                      style={{ left, width: right - left - 3 }}
                      className="pointer-events-none absolute top-2.5 z-30 flex h-8 items-center truncate rounded-lg border-2 border-dashed border-brand-500 bg-brand-50/80 px-2.5 text-xs font-semibold text-brand-700"
                    >
                      {format(addDays(start, s0), 'd MMM', { locale })} → {format(addDays(start, s0 + nights), 'd MMM', { locale })}
                    </div>
                  ) : null
                })()}
            </div>
          ))}

          {/* Occupation par jour */}
          <div className="flex border-t border-sand-200 bg-sand-50">
            <div className="eyebrow sticky left-0 z-20 flex shrink-0 items-center bg-sand-50 px-4" style={{ width: LABEL }}>
              {t('planning.occupancy')}
            </div>
            {days.map((d) => {
              const pct = Math.round((occupiedOn(d) / rooms.length) * 100)
              return (
                <div key={d.toISOString()} style={{ width: COL }} className="shrink-0 border-s border-sand-100 px-2 py-2">
                  <div className="h-1.5 overflow-hidden rounded-full bg-sand-200">
                    <div className="h-full rounded-full bg-zellige-500" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1 text-center text-[10px] text-stone-500 tabular-nums">{pct}%</div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {SOURCES.map((s) => (
          <span key={s} className={`chip ${SOURCE_CHIPS[s]}`}>
            <span className={`h-2 w-2 rounded-full ${SOURCE_COLORS[s]}`} />
            {t(`source.${s}`)}
          </span>
        ))}
        <span className="chip bg-[repeating-linear-gradient(135deg,#e7dccb,#e7dccb_4px,#f3ede3_4px,#f3ede3_8px)] text-stone-600 ring-sand-200">
          {t('planning.closed')}
        </span>
        <span className="ms-auto text-xs text-stone-500">{t('planning.hint')}</span>
      </div>

      {/* Barre d'action sur la sélection */}
      {sel && menuOpen && range && (
        <div className="fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-ink p-2 ps-4 text-white shadow-2xl">
            <span className="me-2 text-sm">
              {format(days[range[0]], 'd MMM', { locale })} → {format(addDays(days[range[1]], 1), 'd MMM', { locale })} ·{' '}
              {t('planning.selection', { count: nights, room: selRoom?.name })}
            </span>
            {can('bookings_create') && (
              <button
                className="btn bg-white px-3 py-1.5 text-ink hover:bg-sand-100"
                onClick={() => {
                  setEditing({
                    room_id: sel.roomId,
                    check_in: iso(days[range[0]]),
                    check_out: iso(addDays(days[range[1]], 1)),
                    // montant prérempli = somme des prix des nuits sélectionnées
                    amount_mad: days.slice(range[0], range[1] + 1).reduce((sum, d) => sum + priceFor(sel.roomId, d).value, 0),
                  })
                  setMenuOpen(false)
                  setSel(null)
                }}
              >
                {t('planning.book')}
              </button>
            )}
            {can('pricing') && (
              <button
                className="btn bg-white/10 px-3 py-1.5 hover:bg-white/20"
                onClick={() => {
                  setPrice(String(priceFor(sel.roomId, days[range[0]]).value))
                  setPriceOpen(true)
                }}
              >
                {t('planning.setPrice')}
              </button>
            )}
            <button className="btn bg-white/10 px-3 py-1.5 hover:bg-white/20" onClick={closeToSale}>
              {t('planning.close')}
            </button>
            <button
              className="px-2 text-lg text-stone-400 hover:text-white"
              onClick={() => {
                setSel(null)
                setMenuOpen(false)
              }}
              aria-label="close"
            >
              ×
            </button>
            {error && <div className="w-full px-1 pb-1 text-xs text-red-300">{error}</div>}
          </div>
        </div>
      )}

      {priceOpen && sel && (
        <Modal title={t('planning.setPrice')} onClose={() => setPriceOpen(false)}>
          <div className="space-y-3">
            <p className="text-sm text-stone-600">{t('planning.selection', { count: nights, room: selRoom?.name })}</p>
            <label className="label">{t('planning.price')}</label>
            <input className="input" type="number" min={0} autoFocus value={price} onChange={(e) => setPrice(e.target.value)} />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button className="btn-primary" onClick={applyPrice}>
              {t('planning.apply')}
            </button>
          </div>
        </Modal>
      )}

      {sheetOpen && <SheetSyncModal onClose={() => (setSheetOpen(false), load())} />}

      {editing && (
        <ReservationForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            load()
          }}
        />
      )}
    </div>
  )
}
