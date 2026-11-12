import { format } from 'date-fns'
import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { mad } from '../lib/dates'
import { supabase } from '../lib/supabase'
import type { PaymentInfo, Pricing } from '../lib/types'
import { promptDialog } from '../lib/dialog'

const ADMIN_TABS = ['subscriptions', 'support', 'settings'] as const
type AdminTab = (typeof ADMIN_TABS)[number]

interface Row {
  property_id: string
  property_name: string
  city: string
  owner_email: string | null
  rooms: number
  plan: 'free' | 'pro'
  status: 'active' | 'pending_payment' | 'expired'
  billing: 'monthly' | 'yearly' | null
  payment_method: 'transfer' | 'cashplus' | null
  amount_mad: number | null
  payment_reference: string | null
  proof_path: string | null
  proof_uploaded_at: string | null
  requested_at: string | null
  current_period_end: string | null
  admin_note: string | null
  is_trial: boolean
  signed_up_at: string
}

interface SupportRow {
  id: string
  user_email: string | null
  topic: string
  subject: string
  message: string
  status: 'open' | 'answered' | 'closed'
  admin_reply: string | null
  created_at: string
}
interface ThreadMessage {
  id: string
  request_id: string
  is_admin: boolean
  body: string
  created_at: string
}
interface SupportInfo {
  email: string
  whatsapp: string
  hours: string
}

const PAYMENT_FIELDS: (keyof PaymentInfo)[] = ['bank_name', 'account_holder', 'rib', 'swift', 'cashplus_name', 'cashplus_phone', 'whatsapp']

/** Espace éditeur RiadDesk : valider les paiements, régler RIB / CashPlus et les tarifs */
export function Admin() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  // riad à mettre en évidence (lien d'une notification)
  const focusId = params.get('property')
  const tab: AdminTab = ADMIN_TABS.includes(params.get('tab') as AdminTab) ? (params.get('tab') as AdminTab) : 'subscriptions'
  const [rows, setRows] = useState<Row[]>([])
  const [payment, setPayment] = useState<PaymentInfo | null>(null)
  const [pricing, setPricing] = useState<Pricing | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [tickets, setTickets] = useState<SupportRow[]>([])
  // réponse au support : ticket en cours d'édition et texte
  const [replying, setReplying] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [thread, setThread] = useState<ThreadMessage[]>([])
  // édition du pack d'un riad
  const [planEdit, setPlanEdit] = useState<{
    id: string
    plan: 'free' | 'trial' | 'pro'
    end: string
    billing: '' | 'monthly' | 'yearly'
    note: string
  } | null>(null)
  const [planSaving, setPlanSaving] = useState(false)
  const [support, setSupport] = useState<SupportInfo>({
    email: '',
    whatsapp: '',
    hours: '',
  })

  const load = useCallback(async () => {
    const [subs, settings, tk] = await Promise.all([
      supabase.rpc('admin_subscriptions'),
      supabase.from('platform_settings').select('*'),
      supabase.from('support_requests').select('*').order('status').order('created_at', { ascending: false }).limit(100),
    ])
    const tks = (tk.data ?? []) as SupportRow[]
    setTickets(tks)
    if (tks.length) {
      const { data: m } = await supabase
        .from('support_messages')
        .select('*')
        .in(
          'request_id',
          tks.map((x) => x.id),
        )
        .order('created_at')
      setThread((m ?? []) as ThreadMessage[])
    }
    setRows((subs.data as Row[]) ?? [])
    for (const s of settings.data ?? []) {
      if (s.key === 'payment') setPayment(s.value)
      if (s.key === 'pricing') setPricing(s.value)
      if (s.key === 'support') setSupport(s.value)
    }
  }, [])

  // recharge à chaque navigation (ex. clic sur une notification alors que la page est déjà ouverte)
  useEffect(() => {
    load()
  }, [load, location.key])

  useEffect(() => {
    if (!focusId || !rows.length) return
    document.getElementById(`riad-${focusId}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
  }, [focusId, rows, location.key])

  async function saveSettings(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('platform_settings').upsert([
      { key: 'payment', value: payment, updated_at: new Date().toISOString() },
      { key: 'pricing', value: pricing, updated_at: new Date().toISOString() },
      { key: 'support', value: support, updated_at: new Date().toISOString() },
    ])
    setMsg(error ? error.message : t('acc.saved'))
  }

  async function viewProof(path: string) {
    const { data } = await supabase.storage.from('payment-proofs').createSignedUrl(path, 300)
    if (data) window.open(data.signedUrl, '_blank', 'noopener')
  }

  async function activate(r: Row) {
    const note = await promptDialog(`${t('admin.activateConfirm', { name: r.property_name })}\n\n${t('admin.notePrompt')}`, r.payment_reference ?? '', { okLabel: t('admin.activate') })
    if (note === null) return
    const { error } = await supabase.rpc('admin_activate_pro', {
      p_property: r.property_id,
      p_note: note,
    })
    setMsg(error ? error.message : t('admin.activated', { name: r.property_name }))
    load()
  }

  function openPlanEditor(r: Row) {
    const today = new Date()
    const plus = (days: number) => new Date(today.getTime() + days * 86400000).toISOString().slice(0, 10)
    const current: 'free' | 'trial' | 'pro' = r.is_trial ? 'trial' : r.plan === 'pro' ? 'pro' : 'free'
    setPlanEdit({
      id: r.property_id,
      plan: current,
      end: r.current_period_end ?? plus(current === 'trial' ? 14 : 30),
      billing: r.billing ?? '',
      note: r.admin_note ?? '',
    })
  }

  async function savePlan(e: FormEvent) {
    e.preventDefault()
    if (!planEdit) return
    setPlanSaving(true)
    const { error } = await supabase.rpc('admin_set_plan', {
      p_property: planEdit.id,
      p_plan: planEdit.plan,
      p_end: planEdit.plan === 'free' ? null : planEdit.end || null,
      p_billing: planEdit.plan === 'pro' && planEdit.billing ? planEdit.billing : null,
      p_note: planEdit.note,
    })
    setPlanSaving(false)
    if (error) return setMsg(error.message)
    setPlanEdit(null)
    setMsg(t('admin.planSaved'))
    load()
  }

  /** Raccourcis de date de fin : à partir d'aujourd'hui */
  const endFromToday = (days: number, months = 0) => {
    const d = new Date()
    d.setMonth(d.getMonth() + months)
    d.setDate(d.getDate() + days)
    return d.toISOString().slice(0, 10)
  }

  function startReply(tk: SupportRow) {
    setReplying(tk.id)
    setDraft('')
  }

  async function sendReply(e: FormEvent, tk: SupportRow) {
    e.preventDefault()
    const text = draft.trim()
    if (!text) return
    setSending(true)
    const { error } = await supabase.from('support_messages').insert({ request_id: tk.id, body: text, is_admin: true })
    setSending(false)
    if (error) return setMsg(error.message)
    setReplying(null)
    setDraft('')
    load()
  }

  async function closeTicket(tk: SupportRow) {
    await supabase.from('support_requests').update({ status: 'closed' }).eq('id', tk.id)
    load()
  }

  const pendingCount = rows.filter((r) => r.status === 'pending_payment').length
  const openTicketCount = tickets.filter((x) => x.status === 'open').length
  const today = new Date().toISOString().slice(0, 10)
  const trialActive = (r: Row) => r.is_trial && r.plan === 'pro' && !!r.current_period_end && r.current_period_end >= today
  const trialOver = (r: Row) => r.is_trial && !!r.current_period_end && r.current_period_end < today && r.status !== 'pending_payment'
  const daysLeft = (r: Row) => Math.round((new Date(r.current_period_end!).getTime() - new Date(today).getTime()) / 86400000) + 1
  const proCount = rows.filter((r) => r.plan === 'pro' && r.status === 'active' && !r.is_trial).length
  const trialCount = rows.filter(trialActive).length

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('admin.title')}
        subtitle={`${t('admin.subtitle', { riads: rows.length, pro: proCount, pending: pendingCount })} · ${t('trial.adminCount', { count: trialCount })}`}
      />
      {msg && <p className="rounded-xl bg-zellige-50 px-4 py-3 text-sm text-zellige-700">{msg}</p>}

      <div className="tabs" role="tablist" aria-label={'Admin'}>
        {ADMIN_TABS.map((k) => {
          const badge = k === 'subscriptions' ? pendingCount : k === 'support' ? openTicketCount : 0
          return (
            <button
              key={k}
              onClick={() => setParams({ tab: k })}
              type="button"
            role="tab"
            aria-selected={tab === k}
            className="tab"
            >
              {t(`admin.tab_${k}`)}
              {badge > 0 && <span className="rounded-full bg-brand-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{badge}</span>}
            </button>
          )
        })}
      </div>

      {tab === 'subscriptions' && (
        <>
          <section className="card overflow-x-auto p-0" tabIndex={0} role="region" aria-label={t('admin.subscriptions')}>
            <div className="eyebrow border-b border-sand-100 p-4">{t('admin.subscriptions')}</div>
            <table className="w-full text-sm">
              <thead className="bg-sand-50 text-xs text-stone-500">
                <tr>
                  {['riad', 'plan', 'payment', 'proof', 'until'].map((h) => (
                    <th key={h} className="px-4 py-2 text-start font-medium">
                      {t(`admin.col_${h}`)}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.property_id}>
                    <tr id={`riad-${r.property_id}`} className={`border-t border-sand-100 ${focusId === r.property_id ? 'bg-brand-50 outline-2 -outline-offset-2 outline-brand-500' : ''} ${r.status === 'pending_payment' ? 'bg-amber-50/50' : ''}`}>
                      <td className="px-4 py-3">
                        <div className="font-medium">{r.property_name}</div>
                        <div className="text-xs text-stone-500">
                          {r.city} · {r.rooms} ch. · {r.owner_email}
                        </div>
                        <div className="text-[11px] text-stone-400">
                          {t('trial.signedUp', {
                            date: format(new Date(r.signed_up_at), 'dd/MM/yyyy'),
                          })}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {trialActive(r) && r.status !== 'pending_payment' ? (
                          <span
                            className={`chip whitespace-nowrap ${daysLeft(r) <= 3 ? 'bg-brand-500 text-white ring-brand-500' : 'bg-brand-50 text-brand-700 ring-brand-100'}`}
                          >
                            {t('trial.adminChip', { count: daysLeft(r) })}
                          </span>
                        ) : trialOver(r) ? (
                          <span className="chip bg-sand-100 text-stone-600 ring-sand-200">{t('trial.ended')}</span>
                        ) : (
                          <span
                            className={`chip whitespace-nowrap ${r.plan === 'pro' && r.status === 'active' ? 'bg-ink text-white ring-ink' : r.status === 'pending_payment' ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-sand-100 text-stone-600 ring-sand-200'}`}
                          >
                            {r.status === 'pending_payment' ? t('admin.pending') : r.plan === 'pro' ? 'Pro' : t('billing.free')}
                          </span>
                        )}
                        {r.is_trial && r.status === 'pending_payment' && <div className="mt-1 text-[11px] text-brand-600">{t('trial.badge')}</div>}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {r.payment_reference && <div className="font-mono font-semibold">{r.payment_reference}</div>}
                        {r.amount_mad != null && (
                          <div className="text-stone-500">
                            {mad(Number(r.amount_mad))} · {r.billing === 'yearly' ? t('billing.yearly') : t('billing.monthly')} ·{' '}
                            {r.payment_method === 'cashplus' ? 'CashPlus' : t('billing.transfer')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {r.proof_path ? (
                          <button className="text-brand-600 hover:underline" onClick={() => viewProof(r.proof_path!)}>
                            📎 {r.proof_uploaded_at && format(new Date(r.proof_uploaded_at), 'dd/MM HH:mm')}
                          </button>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {r.current_period_end ? format(new Date(r.current_period_end), 'dd/MM/yyyy') : '—'}
                        {r.admin_note && <div className="text-stone-400">{r.admin_note}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-end gap-1.5 xl:flex-row xl:justify-end">
                          {r.status === 'pending_payment' && (
                            <button
                              className="btn bg-zellige-500 px-3 py-1.5 text-xs whitespace-nowrap text-white hover:bg-zellige-700"
                              onClick={() => activate(r)}
                            >
                              {t('admin.activate')}
                            </button>
                          )}
                          <button
                            className="btn-primary px-3 py-1.5 text-xs whitespace-nowrap"
                            onClick={() => (planEdit?.id === r.property_id ? setPlanEdit(null) : openPlanEditor(r))}
                          >
                            {t('admin.editPlan')}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {planEdit?.id === r.property_id && (
                      <tr className="border-t border-sand-100 bg-sand-50">
                        <td colSpan={6} className="px-4 py-4">
                          <form onSubmit={savePlan} className="space-y-4">
                            <div className="flex flex-wrap gap-2">
                              {(['free', 'trial', 'pro'] as const).map((k) => (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() =>
                                    setPlanEdit({
                                      ...planEdit,
                                      plan: k,
                                      end: k === 'trial' ? endFromToday(14) : k === 'pro' && !planEdit.end ? endFromToday(0, 1) : planEdit.end,
                                    })
                                  }
                                  className={`rounded-lg border px-4 py-2 text-sm ${planEdit.plan === k ? 'border-ink bg-ink text-sand-100' : 'border-sand-200 bg-white text-ink-soft hover:bg-sand-100'}`}
                                >
                                  {k === 'free' ? t('billing.free') : k === 'trial' ? t('trial.badge') : 'Pro'}
                                </button>
                              ))}
                            </div>
                            {planEdit.plan !== 'free' && (
                              <div className="grid gap-3 sm:grid-cols-[auto_1fr_auto]">
                                <label>
                                  <span className="label">{t('admin.endDate')}</span>
                                  <input
                                    type="date"
                                    className="input"
                                    required={planEdit.plan === 'trial'}
                                    value={planEdit.end}
                                    onChange={(e) =>
                                      setPlanEdit({
                                        ...planEdit,
                                        end: e.target.value,
                                      })
                                    }
                                  />
                                </label>
                                <div>
                                  <span className="label">{t('admin.quickEnd')}</span>
                                  <div className="flex flex-wrap gap-1.5">
                                    {[
                                      ['+15 j', endFromToday(14)],
                                      ['+1 mois', endFromToday(0, 1)],
                                      ['+3 mois', endFromToday(0, 3)],
                                      ['+1 an', endFromToday(0, 12)],
                                    ].map(([label, d]) => (
                                      <button
                                        key={label}
                                        type="button"
                                        className="rounded-md border border-sand-200 bg-white px-2.5 py-1.5 text-xs hover:bg-sand-100"
                                        onClick={() => setPlanEdit({ ...planEdit, end: d })}
                                      >
                                        {label}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                {planEdit.plan === 'pro' && (
                                  <label>
                                    <span className="label">{t('billing.period')}</span>
                                    <select
                                      className="input"
                                      value={planEdit.billing}
                                      onChange={(e) =>
                                        setPlanEdit({
                                          ...planEdit,
                                          billing: e.target.value as '' | 'monthly' | 'yearly',
                                        })
                                      }
                                    >
                                      <option value="">—</option>
                                      <option value="monthly">{t('billing.monthly')}</option>
                                      <option value="yearly">{t('billing.yearly')}</option>
                                    </select>
                                  </label>
                                )}
                              </div>
                            )}
                            <label className="block">
                              <span className="label">{t('admin.note')}</span>
                              <input
                                className="input"
                                maxLength={200}
                                placeholder={t('admin.notePh')}
                                value={planEdit.note}
                                onChange={(e) => setPlanEdit({ ...planEdit, note: e.target.value })}
                              />
                            </label>
                            <div className="flex flex-wrap gap-2">
                              <button className="btn bg-zellige-500 px-4 py-2 text-white hover:bg-zellige-700" disabled={planSaving}>
                                {planSaving ? t('common.loading') : t('common.save')}
                              </button>
                              <button type="button" className="btn-ghost px-4 py-2" onClick={() => setPlanEdit(null)}>
                                {t('common.cancel')}
                              </button>
                            </div>
                          </form>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      {tab === 'support' && (
        <>
          <section className="card p-0">
            <div className="eyebrow border-b border-sand-100 p-4">
              {t('admin.supportRequests')} · {tickets.filter((x) => x.status === 'open').length} {t('admin.openTickets')}
            </div>
            {tickets.length === 0 ? (
              <p className="p-8 text-center text-sm text-stone-400">{t('admin.noTickets')}</p>
            ) : (
              <ul className="divide-y divide-sand-100">
                {tickets.map((tk) => (
                  <li key={tk.id} className={`space-y-1 px-5 py-3 text-sm ${tk.status === 'open' ? 'bg-amber-50/40' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{tk.subject}</span>
                      <span className="text-xs text-stone-400">
                        {t(`support.topic_${tk.topic}`)} · {tk.user_email} · {format(new Date(tk.created_at), 'dd/MM HH:mm')}
                      </span>
                      <span className="ms-auto text-xs">{t(`support.status_${tk.status}`)}</span>
                    </div>
                    {/* Conversation : client à gauche, équipe RiadDesk à droite */}
                    <div className="space-y-2 pt-1">
                      <div className="max-w-[85%] rounded-xl bg-sand-100 px-3 py-2 whitespace-pre-line text-ink-soft">{tk.message}</div>
                      {thread
                        .filter((m) => m.request_id === tk.id)
                        .map((m) => (
                          <div
                            key={m.id}
                            className={`max-w-[85%] rounded-xl px-3 py-2 whitespace-pre-line ${m.is_admin ? 'ms-auto bg-zellige-50 text-zellige-700' : 'bg-sand-100 text-ink-soft'}`}
                          >
                            <div className="mb-0.5 text-[11px] opacity-70">
                              {m.is_admin ? t('support.team') : tk.user_email} · {format(new Date(m.created_at), 'dd/MM HH:mm')}
                            </div>
                            {m.body}
                          </div>
                        ))}
                    </div>
                    {replying === tk.id ? (
                      <form onSubmit={(e) => sendReply(e, tk)} className="space-y-2 pt-2">
                        <label className="label">{t('admin.replyPrompt', { subject: tk.subject })}</label>
                        <textarea
                          className="input min-h-28"
                          autoFocus
                          required
                          maxLength={4000}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          placeholder={t('admin.replyPh')}
                        />
                        <div className="flex flex-wrap gap-2">
                          <button className="btn bg-zellige-500 px-4 py-2 text-white hover:bg-zellige-700" disabled={sending || !draft.trim()}>
                            {sending ? t('common.loading') : t('admin.sendReply')}
                          </button>
                          <button type="button" className="btn-ghost px-4 py-2" onClick={() => setReplying(null)}>
                            {t('common.cancel')}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-wrap gap-2 pt-2">
                        <button className="btn bg-zellige-500 px-4 py-1.5 text-white hover:bg-zellige-700" onClick={() => startReply(tk)}>
                          {t('admin.reply')}
                        </button>
                        {tk.status !== 'closed' && (
                          <button className="btn bg-red-600 px-4 py-1.5 text-white hover:bg-red-700" onClick={() => closeTicket(tk)}>
                            {t('admin.closeTicket')}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {tab === 'settings' && (
        <>
          {payment && pricing && (
            <form onSubmit={saveSettings} className="card space-y-5">
              <div className="eyebrow">{t('admin.settings')}</div>
              <div className="grid gap-3 sm:grid-cols-3">
                {(['pro_monthly_mad', 'pro_yearly_mad', 'free_max_rooms'] as (keyof Pricing)[]).map((k) => (
                  <label key={k}>
                    <span className="label">{t(`admin.${k}`)}</span>
                    <input
                      className="input"
                      type="number"
                      min={0}
                      value={pricing[k]}
                      onChange={(e) => setPricing({ ...pricing, [k]: Number(e.target.value) })}
                    />
                  </label>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {PAYMENT_FIELDS.map((k) => (
                  <label key={k}>
                    <span className="label">{t(`admin.${k}`)}</span>
                    <input className="input" dir="ltr" value={payment[k] ?? ''} onChange={(e) => setPayment({ ...payment, [k]: e.target.value })} />
                  </label>
                ))}
              </div>
              <div className="eyebrow pt-2">{t('admin.supportContact')}</div>
              <div className="grid gap-3 sm:grid-cols-3">
                {(['email', 'whatsapp', 'hours'] as (keyof SupportInfo)[]).map((k) => (
                  <label key={k}>
                    <span className="label">{t(`admin.support_${k}`)}</span>
                    <input className="input" value={support[k] ?? ''} onChange={(e) => setSupport({ ...support, [k]: e.target.value })} />
                  </label>
                ))}
              </div>
              <button className="btn-primary">{t('common.save')}</button>
            </form>
          )}
        </>
      )}
    </div>
  )
}
