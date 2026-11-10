import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { dateLocale, iso, mad, todayIso } from '../lib/dates'
import { confirmDialog } from '../lib/dialog'
import { friendlyError } from '../lib/errors'
import {
  CATEGORY_ICON,
  planDue,
  PRIORITIES,
  PRIORITY_DOT,
  SUGGESTED_PLANS,
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  TRADE_FOR,
  TRADES,
  type Contractor,
  type Plan,
  type Ticket,
  type TicketStatus,
} from '../lib/maintenance'
import { whatsappLink } from '../lib/messages'
import { supabase } from '../lib/supabase'
import type { Reservation, Room } from '../lib/types'

type Tab = 'tickets' | 'plans' | 'contractors'
const COLUMN_STYLE: Record<TicketStatus, string> = {
  todo: 'border-t-red-400',
  in_progress: 'border-t-ochre-500',
  waiting: 'border-t-stone-300',
  done: 'border-t-zellige-500',
}

/** Maintenance : pannes, artisans, entretien périodique */
export function Maintenance() {
  const { t, i18n } = useTranslation()
  const { property, rooms } = useApp()
  const [params, setParams] = useSearchParams()
  const tab: Tab = (['plans', 'contractors'] as Tab[]).includes(params.get('tab') as Tab) ? (params.get('tab') as Tab) : 'tickets'
  const openId = params.get('ticket')
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [contractors, setContractors] = useState<Contractor[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [blocks, setBlocks] = useState<Reservation[]>([])
  const [draft, setDraft] = useState<Partial<Ticket> | null>(null)
  const locale = dateLocale(i18n.language)

  const load = useCallback(async () => {
    if (!property) return
    const since = iso(addDays(new Date(), -90))
    const [tk, ct, pl] = await Promise.all([
      supabase
        .from('maintenance_tickets')
        .select('*')
        .eq('property_id', property.id)
        .or(`status.neq.done,resolved_at.gte.${since}`)
        .order('created_at', { ascending: false })
        .limit(300),
      supabase.from('contractors').select('*').eq('property_id', property.id).order('name'),
      supabase.from('maintenance_plans').select('*').eq('property_id', property.id).order('created_at'),
    ])
    const list = (tk.data ?? []) as Ticket[]
    setTickets(list)
    setContractors((ct.data ?? []) as Contractor[])
    setPlans((pl.data ?? []) as Plan[])
    const ids = list.map((x) => x.block_id).filter(Boolean) as string[]
    setBlocks(ids.length ? (((await supabase.from('reservations').select('*').in('id', ids)).data ?? []) as Reservation[]) : [])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  // ?ticket=… : ouvre directement un ticket (depuis le ménage ou une notification)
  useEffect(() => {
    if (!openId) return
    const found = tickets.find((x) => x.id === openId)
    if (found) setDraft(found)
    else if (property)
      supabase
        .from('maintenance_tickets')
        .select('*')
        .eq('id', openId)
        .maybeSingle()
        .then(({ data }) => data && setDraft(data as Ticket))
  }, [openId, tickets.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const closeModal = () => {
    setDraft(null)
    if (openId) {
      params.delete('ticket')
      setParams(params)
    }
  }

  const today = todayIso()
  const roomName = (id: string | null) => rooms.find((r) => r.id === id)?.name
  const open = tickets.filter((x) => x.status !== 'done')
  const monthStart = today.slice(0, 7)
  const stats = {
    open: open.length,
    urgent: open.filter((x) => x.priority === 'urgent').length,
    blocked: blocks.filter((b) => b.check_in <= today && b.check_out > today).length,
    cost: tickets.filter((x) => x.status === 'done' && x.resolved_at?.slice(0, 7) === monthStart).reduce((a, x) => a + Number(x.cost_mad ?? 0), 0),
  }
  // entretiens en retard ou à faire dans la semaine (pas ceux jamais faits : simple rappel)
  const plansDue = plans.filter((p) => p.active && p.last_done && planDue(p).days <= 7).length

  async function move(tk: Ticket, status: TicketStatus) {
    // « Réparé » ouvre la fiche pour saisir le coût et la solution
    if (status === 'done') return setDraft({ ...tk, status: 'done' })
    await supabase.from('maintenance_tickets').update({ status }).eq('id', tk.id)
    load()
  }

  const tabs: { k: Tab; badge?: number }[] = [{ k: 'tickets', badge: stats.urgent }, { k: 'plans', badge: plansDue }, { k: 'contractors' }]

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('maint.title')}
        subtitle={t('maint.subtitle')}
        actions={
          <button className="btn-primary" onClick={() => setDraft({ status: 'todo', priority: 'normal', category: 'other' })}>
            + {t('maint.newTicket')}
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { k: 'open', v: stats.open, c: 'text-ink' },
          { k: 'urgent', v: stats.urgent, c: stats.urgent ? 'text-red-600' : 'text-stone-400' },
          { k: 'blocked', v: stats.blocked, c: stats.blocked ? 'text-brand-600' : 'text-stone-400' },
          { k: 'costMonth', v: mad(stats.cost), c: 'text-ink' },
        ].map((s) => (
          <div key={s.k} className="card">
            <div className="eyebrow">{t(`maint.stat_${s.k}`)}</div>
            <div className={`mt-1 font-display text-3xl font-semibold ${s.c}`}>{s.v}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 border-b border-sand-200">
        {tabs.map(({ k, badge }) => (
          <button
            key={k}
            onClick={() => setParams(k === 'tickets' ? {} : { tab: k })}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${tab === k ? 'border-ink text-ink' : 'border-transparent text-stone-500 hover:text-ink'}`}
          >
            {t(`maint.tab_${k}`)}
            {!!badge && <span className="rounded-full bg-brand-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{badge}</span>}
          </button>
        ))}
      </div>

      {tab === 'tickets' && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {TICKET_STATUSES.map((st) => {
            const col = tickets
              .filter((x) => x.status === st)
              .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || b.created_at.localeCompare(a.created_at))
            return (
              <section key={st} className={`flex flex-col rounded-2xl border-t-4 bg-sand-50 p-3 ring-1 ring-sand-200/70 ${COLUMN_STYLE[st]}`}>
                <h2 className="mb-3 flex items-center justify-between px-1 font-display font-semibold text-ink">
                  {t(`maint.status_${st}`)}
                  <span className="text-sm font-normal text-stone-500">{col.length}</span>
                </h2>
                {col.length === 0 && <p className="px-1 py-6 text-center text-xs text-stone-400">{st === 'done' ? t('maint.noneDone') : '—'}</p>}
                <ul className="space-y-2">
                  {col.map((tk) => {
                    const block = blocks.find((b) => b.id === tk.block_id)
                    const ct = contractors.find((c) => c.id === tk.contractor_id)
                    const late = tk.due_on && tk.status !== 'done' && tk.due_on < today
                    return (
                      <li key={tk.id} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-sand-200/70">
                        <button className="block w-full text-start" onClick={() => setDraft(tk)}>
                          <div className="flex items-start gap-2">
                            <span className="text-lg leading-6">{CATEGORY_ICON[tk.category]}</span>
                            <span className="flex-1 text-sm font-semibold text-ink">{tk.title}</span>
                            <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${PRIORITY_DOT[tk.priority]}`} title={t(`maint.priority_${tk.priority}`)} />
                          </div>
                          <div className="mt-1 text-xs text-stone-500">
                            {roomName(tk.room_id) ?? tk.area ?? t('maint.common')}
                            {ct && ` · 👷 ${ct.name}`}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                            {block && block.check_out > today && (
                              <span className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-700">
                                ⛔ {t('maint.blockedUntil', { date: format(addDays(parseISO(block.check_out), -1), 'd MMM', { locale }) })}
                              </span>
                            )}
                            {tk.due_on && tk.status !== 'done' && (
                              <span className={`rounded px-1.5 py-0.5 ${late ? 'bg-red-50 text-red-700' : 'bg-sand-100 text-stone-600'}`}>
                                📅 {format(parseISO(tk.due_on), 'd MMM', { locale })}
                              </span>
                            )}
                            {tk.hk_photo_id && <span className="rounded bg-sand-100 px-1.5 py-0.5 text-stone-600">🧹 {t('maint.fromHk')}</span>}
                            {tk.cost_mad != null && <span className="rounded bg-zellige-50 px-1.5 py-0.5 text-zellige-700">{mad(Number(tk.cost_mad))}</span>}
                            {tk.status === 'done' && tk.resolved_at && (
                              <span className="text-stone-400">✓ {format(parseISO(tk.resolved_at), 'd MMM', { locale })}</span>
                            )}
                          </div>
                        </button>
                        {tk.status !== 'done' && (
                          <div className="mt-2 flex flex-wrap gap-1.5 border-t border-sand-100 pt-2">
                            {TICKET_STATUSES.filter((s) => s !== tk.status).map((s) => (
                              <button
                                key={s}
                                onClick={() => move(tk, s)}
                                className={`rounded-lg px-2 py-1 text-[11px] font-medium ${s === 'done' ? 'bg-zellige-500 text-white hover:bg-zellige-700' : 'bg-sand-100 text-stone-600 hover:bg-sand-200'}`}
                              >
                                {s === 'done' ? '✓ ' : '→ '}
                                {t(`maint.status_${s}`)}
                              </button>
                            ))}
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            )
          })}
        </div>
      )}

      {tab === 'plans' && <PlansTab plans={plans} rooms={rooms} onChange={load} onTicket={(p) => setDraft({ status: 'todo', priority: 'normal', category: 'other', title: p.title, room_id: p.room_id })} />}
      {tab === 'contractors' && <ContractorsTab contractors={contractors} tickets={tickets} onChange={load} />}

      {draft && (
        <TicketModal
          key={draft.id ?? 'new'}
          initial={draft}
          contractors={contractors}
          rooms={rooms}
          block={blocks.find((b) => b.id === draft.block_id) ?? null}
          onClose={closeModal}
          onSaved={() => {
            closeModal()
            load()
          }}
        />
      )}
    </div>
  )
}

/** Fiche d'un ticket : création, suivi, blocage de la chambre, clôture avec dépense */
function TicketModal({
  initial,
  contractors,
  rooms,
  block,
  onClose,
  onSaved,
}: {
  initial: Partial<Ticket>
  contractors: Contractor[]
  rooms: Room[]
  block: Reservation | null
  onClose: () => void
  onSaved: () => void
}) {
  const { t, i18n } = useTranslation()
  const { property, can } = useApp()
  const locale = dateLocale(i18n.language)
  const [f, setF] = useState<Partial<Ticket>>(initial)
  const [origin, setOrigin] = useState<{ url?: string; audio?: string; note?: string | null; author?: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [blockFrom, setBlockFrom] = useState(todayIso())
  const [blockTo, setBlockTo] = useState(todayIso())
  // déjà réparé en base (resolved_at n'existe que pour un ticket clos)
  const wasDone = !!initial.resolved_at
  const closing = f.status === 'done' && !wasDone
  const [recordCash, setRecordCash] = useState(true)
  const today = todayIso()
  const blockActive = !!block && block.check_out > today
  const [releaseBlock, setReleaseBlock] = useState(true)
  const set = (patch: Partial<Ticket>) => setF((cur) => ({ ...cur, ...patch }))

  // réclamation d'origine (photo / message vocal de l'app ménage)
  useEffect(() => {
    if (!initial.hk_photo_id) return
    ;(async () => {
      const { data: p } = await supabase.from('hk_photos').select('path, audio_path, note, author_name').eq('id', initial.hk_photo_id!).maybeSingle()
      if (!p) return
      const paths = [p.path, p.audio_path].filter(Boolean) as string[]
      const { data: signed } = paths.length ? await supabase.storage.from('hk-photos').createSignedUrls(paths, 3600) : { data: [] }
      const url = (k: string | null) => (k ? signed?.find((s) => s.path === k)?.signedUrl || undefined : undefined)
      setOrigin({ url: url(p.path), audio: url(p.audio_path), note: p.note, author: p.author_name })
    })()
  }, [initial.hk_photo_id])

  const contractor = contractors.find((c) => c.id === f.contractor_id)
  const suggested = contractors.filter((c) => c.active && TRADE_FOR[f.category ?? 'other'] === c.trade)

  /** Libère la chambre : supprime le blocage s'il n'a pas commencé, sinon l'arrête aujourd'hui */
  async function release() {
    if (!block) return
    if (block.check_in >= today) await supabase.from('reservations').delete().eq('id', block.id)
    else await supabase.from('reservations').update({ check_out: today }).eq('id', block.id)
  }

  async function save() {
    if (!property || !f.title?.trim()) return setError(t('maint.titleRequired'))
    setBusy(true)
    setError(null)
    const row = {
      property_id: property.id,
      room_id: f.room_id || null,
      area: f.room_id ? null : f.area?.trim() || null,
      category: f.category ?? 'other',
      title: f.title.trim(),
      description: f.description?.trim() || null,
      priority: f.priority ?? 'normal',
      status: f.status ?? 'todo',
      contractor_id: f.contractor_id || null,
      cost_mad: f.cost_mad === null || f.cost_mad === undefined || (f.cost_mad as unknown) === '' ? null : Number(f.cost_mad),
      due_on: f.due_on || null,
      resolution: f.resolution?.trim() || null,
      reported_by: f.reported_by ?? null,
    }
    let cashId = f.cash_movement_id ?? null
    // clôture : dépense en caisse (une seule fois)
    if (closing && recordCash && can('cash') && row.cost_mad && !cashId) {
      const { data, error } = await supabase
        .from('cash_movements')
        .insert({
          property_id: property.id,
          occurred_on: today,
          kind: 'expense',
          method: 'cash',
          amount_mad: row.cost_mad,
          label: `${t('maint.cashLabel')} · ${row.title}${contractor ? ` — ${contractor.name}` : ''}`,
          category: 'maintenance',
          doc_type: 'none',
        })
        .select('id')
        .single()
      if (error) {
        setBusy(false)
        return setError(error.message)
      }
      cashId = data.id
    }
    const q = f.id
      ? supabase.from('maintenance_tickets').update({ ...row, cash_movement_id: cashId }).eq('id', f.id)
      : supabase.from('maintenance_tickets').insert({ ...row, cash_movement_id: cashId })
    const { error } = await q
    if (error) {
      setBusy(false)
      return setError(error.message)
    }
    if (closing && releaseBlock && blockActive) await release()
    setBusy(false)
    onSaved()
  }

  /** Bloque la chambre à la vente (planning, Google Sheet, iCal des plateformes) */
  async function blockRoom() {
    if (!property || !f.id || !f.room_id) return
    if (blockTo < blockFrom) return setError(t('maint.badDates'))
    setBusy(true)
    const { data, error } = await supabase
      .from('reservations')
      .insert({
        property_id: property.id,
        room_id: f.room_id,
        status: 'blocked',
        source: 'direct',
        check_in: blockFrom,
        check_out: iso(addDays(parseISO(blockTo), 1)),
        notes: `🔧 ${f.title}`,
      })
      .select('id')
      .single()
    if (error) {
      setBusy(false)
      return setError(friendlyError(error) ?? error.message)
    }
    await supabase.from('maintenance_tickets').update({ block_id: data.id }).eq('id', f.id)
    setBusy(false)
    onSaved()
  }

  async function releaseNow() {
    if (!(await confirmDialog(t('maint.releaseConfirm')))) return
    await release()
    onSaved()
  }

  async function remove() {
    if (!f.id || !(await confirmDialog(t('maint.deleteConfirm', { title: f.title }), { danger: true, okLabel: t('common.delete') }))) return
    if (blockActive) await release()
    await supabase.from('maintenance_tickets').delete().eq('id', f.id)
    onSaved()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-2xl space-y-4 rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <h2 className="section-title">{f.id ? (closing ? t('maint.closeTitle') : t('maint.editTicket')) : t('maint.newTicket')}</h2>
          <button className="text-2xl leading-none text-stone-400 hover:text-ink" onClick={onClose} aria-label="×">
            ×
          </button>
        </div>

        {origin && (
          <div className="flex gap-3 rounded-xl bg-red-50/60 p-3 text-sm ring-1 ring-red-100">
            {origin.url && <img src={origin.url} alt="" className="h-20 w-20 rounded-lg object-cover" />}
            <div className="min-w-0 flex-1">
              <div className="font-medium text-red-700">🧹 {t('maint.hkOrigin', { name: origin.author })}</div>
              {origin.note && <p className="text-ink-soft">« {origin.note} »</p>}
              {origin.audio && <audio src={origin.audio} controls preload="metadata" className="mt-1 h-9 w-full" />}
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label">{t('maint.ticketTitle')}</label>
            <input className="input" value={f.title ?? ''} maxLength={160} onChange={(e) => set({ title: e.target.value })} placeholder={t('maint.titlePlaceholder')} />
          </div>
          <div>
            <label className="label">{t('maint.category')}</label>
            <select className="input" value={f.category} onChange={(e) => set({ category: e.target.value as Ticket['category'] })}>
              {TICKET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_ICON[c]} {t(`maint.cat_${c}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">{t('maint.priority')}</label>
            <div className="flex gap-1.5">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => set({ priority: p })}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm ring-1 ${f.priority === p ? 'bg-ink text-white ring-ink' : 'bg-white text-ink-soft ring-sand-200'}`}
                >
                  <span className={`h-2 w-2 rounded-full ${PRIORITY_DOT[p]}`} />
                  {t(`maint.priority_${p}`)}
                </button>
              ))}
            </div>
          </div>
          <div className={f.room_id ? 'sm:col-span-2' : ''}>
            <label className="label">{t('maint.where')}</label>
            <select className="input" value={f.room_id ?? ''} onChange={(e) => set({ room_id: e.target.value || null })}>
              <option value="">{t('maint.common')}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          {!f.room_id && (
            <div>
              <label className="label">{t('maint.area')}</label>
              <input className="input" value={f.area ?? ''} maxLength={80} onChange={(e) => set({ area: e.target.value })} placeholder={t('maint.areaPlaceholder')} />
            </div>
          )}
          <div className="sm:col-span-2">
            <label className="label">{t('maint.description')}</label>
            <textarea className="input min-h-20" maxLength={2000} value={f.description ?? ''} onChange={(e) => set({ description: e.target.value })} />
          </div>
          <div>
            <label className="label">{t('maint.contractor')}</label>
            <select className="input" value={f.contractor_id ?? ''} onChange={(e) => set({ contractor_id: e.target.value || null })}>
              <option value="">—</option>
              {suggested.length > 0 && (
                <optgroup label={t('maint.suggested')}>
                  {suggested.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {t(`maint.trade_${c.trade}`)}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label={t('maint.allContractors')}>
                {contractors
                  .filter((c) => c.active || c.id === f.contractor_id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {t(`maint.trade_${c.trade}`)}
                    </option>
                  ))}
              </optgroup>
            </select>
            {contractor?.phone && (
              <div className="mt-1.5 flex gap-3 text-xs">
                <a className="text-brand-600 hover:underline" href={`tel:${contractor.phone.replace(/[^\d+]/g, '')}`}>
                  📞 {contractor.phone}
                </a>
                <a
                  className="text-[#128C7E] hover:underline"
                  target="_blank"
                  rel="noreferrer"
                  href={whatsappLink(contractor.phone, t('maint.waContractor', { title: f.title ?? '', where: rooms.find((r) => r.id === f.room_id)?.name ?? f.area ?? '', property: property?.name }))}
                >
                  💬 WhatsApp
                </a>
              </div>
            )}
          </div>
          <div>
            <label className="label">{t('maint.dueOn')}</label>
            <input type="date" className="input" value={f.due_on ?? ''} onChange={(e) => set({ due_on: e.target.value || null })} />
          </div>
          <div>
            <label className="label">{t('maint.status')}</label>
            <select className="input" value={f.status} onChange={(e) => set({ status: e.target.value as TicketStatus })}>
              {TICKET_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`maint.status_${s}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">{t('maint.cost')}</label>
            <input
              type="number"
              min={0}
              className="input"
              value={f.cost_mad ?? ''}
              onChange={(e) => set({ cost_mad: e.target.value === '' ? null : (e.target.value as unknown as number) })}
            />
          </div>
          {(f.status === 'done' || f.resolution) && (
            <div className="sm:col-span-2">
              <label className="label">{t('maint.resolution')}</label>
              <input className="input" maxLength={1000} value={f.resolution ?? ''} onChange={(e) => set({ resolution: e.target.value })} placeholder={t('maint.resolutionPlaceholder')} />
            </div>
          )}
        </div>

        {/* Clôture : dépense en caisse et libération de la chambre */}
        {closing && (
          <div className="space-y-2 rounded-xl bg-zellige-50 p-3 text-sm">
            {!f.cash_movement_id && can('cash') && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={recordCash} onChange={(e) => setRecordCash(e.target.checked)} />
                {t('maint.recordCash')}
              </label>
            )}
            {blockActive && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={releaseBlock} onChange={(e) => setReleaseBlock(e.target.checked)} />
                {t('maint.releaseOnDone')}
              </label>
            )}
          </div>
        )}
        {f.cash_movement_id && <p className="text-xs text-zellige-700">✓ {t('maint.inCash')}</p>}

        {/* Blocage de la chambre dans le planning */}
        {f.id && f.room_id && f.status !== 'done' && (
          <div className="rounded-xl bg-sand-50 p-3 text-sm">
            {blockActive ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-brand-700">
                  ⛔ {t('maint.blockedRange', {
                    from: format(parseISO(block!.check_in), 'd MMM', { locale }),
                    to: format(addDays(parseISO(block!.check_out), -1), 'd MMM', { locale }),
                  })}
                </span>
                <button className="btn-ghost px-3 py-1.5 text-xs" onClick={releaseNow}>
                  {t('maint.release')}
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-full text-stone-600">{t('maint.blockHelp')}</div>
                <div>
                  <label className="label">{t('maint.from')}</label>
                  <input type="date" className="input" value={blockFrom} onChange={(e) => setBlockFrom(e.target.value)} />
                </div>
                <div>
                  <label className="label">{t('maint.to')}</label>
                  <input type="date" className="input" value={blockTo} min={blockFrom} onChange={(e) => setBlockTo(e.target.value)} />
                </div>
                <button className="btn bg-brand-500 px-3 py-2 text-sm text-white hover:bg-brand-600" disabled={busy} onClick={blockRoom}>
                  ⛔ {t('maint.blockRoom', { nights: differenceInCalendarDays(parseISO(blockTo), parseISO(blockFrom)) + 1 })}
                </button>
              </div>
            )}
          </div>
        )}

        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {f.id ? (
            <button className="text-sm text-red-600 hover:underline" onClick={remove}>
              {t('common.delete')}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button className="btn-primary" disabled={busy} onClick={save}>
              {busy ? '…' : closing ? `✓ ${t('maint.markDone')}` : t('common.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Entretien périodique */
function PlansTab({ plans, rooms, onChange, onTicket }: { plans: Plan[]; rooms: Room[]; onChange: () => void; onTicket: (p: Plan) => void }) {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const locale = dateLocale(i18n.language)
  const lang = i18n.language.slice(0, 2)
  const [title, setTitle] = useState('')
  const [every, setEvery] = useState(90)
  const [roomId, setRoomId] = useState('')
  const [last, setLast] = useState('')

  const sorted = useMemo(
    () =>
      plans
        .filter((p) => p.active)
        .map((p) => ({ p, ...planDue(p) }))
        .sort((a, b) => a.days - b.days),
    [plans],
  )

  async function add() {
    if (!property || !title.trim()) return
    await supabase.from('maintenance_plans').insert({ property_id: property.id, title: title.trim(), every_days: every, room_id: roomId || null, last_done: last || null })
    setTitle('')
    setLast('')
    onChange()
  }

  async function addSuggested() {
    if (!property) return
    const existing = new Set(plans.map((p) => p.title))
    const rows = SUGGESTED_PLANS.map((s) => ({ property_id: property.id, title: s.title[lang] ?? s.title.fr, every_days: s.every_days })).filter((r) => !existing.has(r.title))
    if (rows.length) await supabase.from('maintenance_plans').insert(rows)
    onChange()
  }

  async function done(p: Plan) {
    await supabase.from('maintenance_plans').update({ last_done: todayIso() }).eq('id', p.id)
    onChange()
  }

  async function remove(p: Plan) {
    if (!(await confirmDialog(t('maint.planDeleteConfirm', { title: p.title }), { danger: true, okLabel: t('common.delete') }))) return
    await supabase.from('maintenance_plans').delete().eq('id', p.id)
    onChange()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-3">
        {sorted.length === 0 ? (
          <div className="card space-y-3 text-center">
            <p className="text-sm text-stone-500">{t('maint.noPlans')}</p>
            <button className="btn-primary mx-auto" onClick={addSuggested}>
              {t('maint.addSuggested')}
            </button>
          </div>
        ) : (
          <ul className="space-y-2">
            {sorted.map(({ p, due, days }) => {
              const tone = !p.last_done ? 'bg-sand-100 text-stone-600' : days < 0 ? 'bg-red-50 text-red-700' : days <= 7 ? 'bg-amber-50 text-amber-800' : 'bg-zellige-50 text-zellige-700'
              return (
                <li key={p.id} className="card flex flex-wrap items-center gap-3">
                  <div className="min-w-48 flex-1">
                    <div className="font-semibold text-ink">{p.title}</div>
                    <div className="text-xs text-stone-500">
                      {rooms.find((r) => r.id === p.room_id)?.name ?? t('maint.allRiad')} · {t('maint.everyDays', { count: p.every_days })}
                      {p.last_done && ` · ${t('maint.lastDone', { date: format(parseISO(p.last_done), 'd MMM yyyy', { locale }) })}`}
                    </div>
                  </div>
                  <span className={`chip ${tone}`}>
                    {!p.last_done || !due
                      ? t('maint.neverDone')
                      : days < 0
                        ? t('maint.overdue', { count: -days })
                        : days === 0
                          ? t('maint.dueToday')
                          : t('maint.dueIn', { date: format(due, 'd MMM', { locale }), count: days })}
                  </span>
                  <div className="flex gap-1.5">
                    <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => onTicket(p)} title={t('maint.toTicket')}>
                      🔧
                    </button>
                    <button className="btn bg-zellige-500 px-3 py-1.5 text-xs text-white hover:bg-zellige-700" onClick={() => done(p)}>
                      ✓ {t('maint.doneToday')}
                    </button>
                    <button className="px-1.5 text-stone-400 hover:text-red-600" onClick={() => remove(p)} aria-label={t('common.delete')}>
                      ×
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <aside className="card h-fit space-y-3">
        <h2 className="section-title">{t('maint.addPlan')}</h2>
        <div>
          <label className="label">{t('maint.planTitle')}</label>
          <input className="input" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder={t('maint.planPlaceholder')} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">{t('maint.every')}</label>
            <select className="input" value={every} onChange={(e) => setEvery(Number(e.target.value))}>
              {[7, 30, 60, 90, 180, 365].map((n) => (
                <option key={n} value={n}>
                  {t(`maint.period_${n}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">{t('maint.lastDoneLabel')}</label>
            <input type="date" className="input" value={last} max={todayIso()} onChange={(e) => setLast(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="label">{t('maint.where')}</label>
          <select className="input" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
            <option value="">{t('maint.allRiad')}</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <button className="btn-primary w-full" onClick={add}>
          {t('maint.addPlan')}
        </button>
        {plans.length > 0 && (
          <button className="w-full text-center text-xs text-stone-500 underline" onClick={addSuggested}>
            {t('maint.addSuggested')}
          </button>
        )}
      </aside>
    </div>
  )
}

/** Carnet d'artisans */
function ContractorsTab({ contractors, tickets, onChange }: { contractors: Contractor[]; tickets: Ticket[]; onChange: () => void }) {
  const { t } = useTranslation()
  const { property } = useApp()
  const [f, setF] = useState<Partial<Contractor>>({ trade: 'plumber' })
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!property || !f.name?.trim()) return setError(t('maint.nameRequired'))
    const row = { property_id: property.id, name: f.name.trim(), trade: f.trade ?? 'other', phone: f.phone?.trim() || null, notes: f.notes?.trim() || null }
    const { error } = f.id ? await supabase.from('contractors').update(row).eq('id', f.id) : await supabase.from('contractors').insert(row)
    if (error) return setError(error.message)
    setError(null)
    setF({ trade: 'plumber' })
    onChange()
  }

  async function remove(c: Contractor) {
    if (!(await confirmDialog(t('maint.contractorDeleteConfirm', { name: c.name }), { danger: true, okLabel: t('common.delete') }))) return
    await supabase.from('contractors').delete().eq('id', c.id)
    onChange()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div>
        {contractors.length === 0 ? (
          <p className="card text-center text-sm text-stone-400">{t('maint.noContractors')}</p>
        ) : (
          <ul className="space-y-3">
            {contractors.map((c) => {
              const jobs = tickets.filter((x) => x.contractor_id === c.id)
              const spent = jobs.reduce((a, x) => a + Number(x.cost_mad ?? 0), 0)
              return (
                <li key={c.id} className="card space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display text-lg font-semibold text-ink">{c.name}</div>
                      <div className="text-xs text-stone-500">{t(`maint.trade_${c.trade}`)}</div>
                    </div>
                    <div className="flex gap-2 text-xs">
                      <button className="text-stone-500 hover:text-ink" onClick={() => setF(c)}>
                        {t('common.edit')}
                      </button>
                      <button className="text-stone-400 hover:text-red-600" onClick={() => remove(c)}>
                        ×
                      </button>
                    </div>
                  </div>
                  {c.phone && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      <a className="whitespace-nowrap text-brand-600 hover:underline" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} dir="ltr">
                        📞 {c.phone}
                      </a>
                      <a className="text-[#128C7E] hover:underline" href={whatsappLink(c.phone, '')} target="_blank" rel="noreferrer">
                        💬 WhatsApp
                      </a>
                    </div>
                  )}
                  {c.notes && <p className="text-sm text-ink-soft">{c.notes}</p>}
                  <div className="text-xs text-stone-500">{t('maint.jobs', { count: jobs.length, amount: mad(spent) })}</div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <aside className="card h-fit space-y-3">
        <h2 className="section-title">{f.id ? t('maint.editContractor') : t('maint.addContractor')}</h2>
        <div>
          <label className="label">{t('maint.name')}</label>
          <input className="input" value={f.name ?? ''} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div>
          <label className="label">{t('maint.trade')}</label>
          <select className="input" value={f.trade} onChange={(e) => setF({ ...f, trade: e.target.value as Contractor['trade'] })}>
            {TRADES.map((x) => (
              <option key={x} value={x}>
                {t(`maint.trade_${x}`)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">{t('maint.phone')}</label>
          <input className="input" dir="ltr" value={f.phone ?? ''} maxLength={40} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+212 6…" />
        </div>
        <div>
          <label className="label">{t('maint.notes')}</label>
          <input className="input" value={f.notes ?? ''} maxLength={500} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder={t('maint.notesPlaceholder')} />
        </div>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex gap-2">
          {f.id && (
            <button className="btn-ghost flex-1" onClick={() => setF({ trade: 'plumber' })}>
              {t('common.cancel')}
            </button>
          )}
          <button className="btn-primary flex-1" onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </aside>
    </div>
  )
}
