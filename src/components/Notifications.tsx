import { formatDistanceToNow, parseISO } from 'date-fns'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { dateLocale } from '../lib/dates'
import { desktopEnabled, desktopPermission, enablePush, ensureServiceWorker, showDesktop } from '../lib/desktopNotify'
import { supabase } from '../lib/supabase'

export interface Notif {
  id: string
  type: string
  data: Record<string, string | number | null>
  link: string | null
  read_at: string | null
  created_at: string
}

export const NOTIF_TYPES = [
  'booking_request',
  'sheet_booking',
  'booking_cancelled',
  'hk_issue',
  'hk_done',
  'hk_rejected',
  'sync_error',
  'support_reply',
  'pro_activated',
  'service_request',
  'review',
  'review_low',
  'stock_low',
  'monthly_report',
  'maintenance_new',
  'stdn_reminder',
  'unassigned_booking',
] as const
export const ADMIN_NOTIF_TYPES = ['support_new', 'payment_proof'] as const

const ICON: Record<string, string> = {
  booking_request: '🛎️',
  sheet_booking: '📗',
  booking_cancelled: '✖️',
  hk_issue: '⚠️',
  hk_done: '🧹',
  hk_rejected: '↩️',
  sync_error: '🔌',
  support_reply: '💬',
  pro_activated: '⭐',
  service_request: '✨',
  review: '⭐',
  review_low: '⚠️',
  stock_low: '📦',
  monthly_report: '📊',
  maintenance_new: '🔧',
  support_new: '📨',
  payment_proof: '🧾',
  push_test: '🔔',
  checkin: '🪪',
  announcement: '📣',
  stdn_reminder: '🏛️',
  unassigned_booking: '📌',
}

/** Texte d'une notification dans la langue de l'utilisateur */
export function useNotifText() {
  const { t } = useTranslation()
  return (n: Pick<Notif, 'type' | 'data'>) => {
    const d = n.data ?? {}
    const fmt = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}` : (v ?? ''))
    const params = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, fmt(v)]))
    if (n.type === 'hk_issue' && d.category) params.category = t(`hkapp.${d.category}`)
    if (n.type === 'sync_error') params.source = d.source === 'zoho' ? 'Zoho Books' : 'Google Sheet'
    return { title: t(`notif.${n.type}.title`, params), body: t(`notif.${n.type}.body`, params) }
  }
}

function playChime() {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = 880
    g.gain.setValueAtTime(0.06, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.35)
  } catch {
    /* audio indisponible */
  }
}

/** Cloche + panneau + alertes en temps réel */
export function NotificationBell() {
  const { t, i18n } = useTranslation()
  const { session } = useApp()
  const navigate = useNavigate()
  const text = useNotifText()
  const [items, setItems] = useState<Notif[]>([])
  const [open, setOpen] = useState(false)
  const [toasts, setToasts] = useState<Notif[]>([])
  const panel = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const uid = session?.user.id
  const unread = items.filter((n) => !n.read_at).length

  const load = useCallback(async () => {
    if (!uid) return
    const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(40)
    setItems((data ?? []) as Notif[])
  }, [uid])

  useEffect(() => {
    load()
  }, [load])

  // service worker : clic sur une notification du bureau -> navigation dans l'app déjà ouverte
  useEffect(() => {
    ensureServiceWorker()
    const onMsg = (e: MessageEvent) => e.data?.type === 'navigate' && navigate(new URL(e.data.url).pathname + new URL(e.data.url).search)
    navigator.serviceWorker?.addEventListener('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
  }, [navigate])

  // Web Push : cet appareil reste abonné (et dans la bonne langue) tant que les alertes du bureau sont activées
  useEffect(() => {
    if (uid && desktopPermission() === 'granted' && desktopEnabled()) enablePush(i18n.language)
  }, [uid, i18n.language])

  // Temps réel : nouvelles notifications
  useEffect(() => {
    if (!uid) return
    const channel = supabase
      .channel(`notifications-${uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, (payload) => {
        const n = payload.new as Notif
        setItems((prev) => [n, ...prev.filter((x) => x.id !== n.id)].slice(0, 40))
        setToasts((prev) => [...prev, n].slice(-3))
        setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== n.id)), 7000)
        if (localStorage.getItem('notifSound') !== 'off') playChime()
        // sur le bureau (macOS / Windows), même quand Riadivo est ouvert
        const { title, body } = text(n)
        showDesktop(title, body, n.link, n.id, () => n.link && navigate(n.link))
      })
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps

  // fermer le panneau au clic extérieur
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !panel.current?.contains(e.target as Node) && !popup.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  async function openNotif(n: Notif) {
    if (!n.read_at) {
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)))
      await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id)
    }
    setOpen(false)
    setToasts((prev) => prev.filter((x) => x.id !== n.id))
    if (n.link) navigate(n.link)
  }

  async function markAll() {
    const now = new Date().toISOString()
    setItems((prev) => prev.map((x) => (x.read_at ? x : { ...x, read_at: now })))
    await supabase.from('notifications').update({ read_at: now }).is('read_at', null)
  }

  async function clearRead() {
    setItems((prev) => prev.filter((x) => !x.read_at))
    await supabase.from('notifications').delete().not('read_at', 'is', null)
  }

  const locale = dateLocale(i18n.language)

  return (
    <div className="relative" ref={panel}>
      <button
        className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition ${open ? 'bg-ink text-white' : 'text-stone-600 hover:bg-sand-100 hover:text-ink'}`}
        onClick={() => setOpen(!open)}
        aria-label={t('notif.title')}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute -end-0.5 -top-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold text-white ring-2 ring-sand-50">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={popup}
            className="fixed start-4 top-16 z-[70] w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-sand-200 bg-white shadow-2xl md:start-[17rem] md:top-4"
          >
            <div className="flex items-center gap-2 border-b border-sand-100 px-4 py-3">
              <div className="font-display text-lg font-semibold">{t('notif.title')}</div>
              {unread > 0 && <span className="chip bg-brand-50 text-brand-700 ring-brand-100">{unread}</span>}
              <button className="ms-auto text-xs text-stone-500 hover:text-ink" onClick={markAll} disabled={!unread}>
                {t('notif.markAll')}
              </button>
            </div>
            <ul className="max-h-[60vh] divide-y divide-sand-100 overflow-y-auto">
              {items.length === 0 && <li className="p-8 text-center text-sm text-stone-400">{t('notif.empty')}</li>}
              {items.map((n) => {
                const { title, body } = text(n)
                return (
                  <li key={n.id}>
                    <button
                      onClick={() => openNotif(n)}
                      className={`flex w-full gap-3 px-4 py-3 text-start transition hover:bg-sand-50 ${n.read_at ? '' : 'bg-brand-50/40'}`}
                    >
                      <span className="mt-0.5 text-lg">{ICON[n.type] ?? '🔔'}</span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${n.read_at ? 'text-stone-700' : 'font-semibold'}`}>{title}</span>
                        <span className="block truncate text-xs text-stone-500">{body}</span>
                        <span className="mt-0.5 block text-[11px] text-stone-400">
                          {formatDistanceToNow(parseISO(n.created_at), { addSuffix: true, locale })}
                        </span>
                      </span>
                      {!n.read_at && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand-500" />}
                    </button>
                  </li>
                )
              })}
            </ul>
            <div className="flex items-center justify-between border-t border-sand-100 px-4 py-2.5 text-xs">
              <button className="text-stone-500 hover:text-ink" onClick={clearRead}>
                {t('notif.clearRead')}
              </button>
              <button
                className="text-brand-600 hover:underline"
                onClick={() => {
                  setOpen(false)
                  navigate('/settings?tab=notifications')
                }}
              >
                {t('notif.preferences')}
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* Alertes en temps réel */}
      {createPortal(
        <div className="fixed end-4 bottom-4 z-[70] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
          {toasts.map((n) => {
            const { title, body } = text(n)
            return (
              <button
                key={n.id}
                onClick={() => openNotif(n)}
                className="flex gap-3 rounded-2xl bg-ink p-4 text-start text-white shadow-2xl ring-1 ring-white/10"
              >
                <span className="text-lg">{ICON[n.type] ?? '🔔'}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-xs text-stone-300">{body}</span>
                </span>
              </button>
            )
          })}
        </div>,
        document.body,
      )}
    </div>
  )
}
