import { format } from 'date-fns'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { openTour } from '../components/Tour'
import { PageHeader } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'

interface SupportInfo {
  email: string
  whatsapp: string
  hours: string
}
interface Request {
  id: string
  topic: string
  subject: string
  message: string
  status: 'open' | 'answered' | 'closed'
  admin_reply: string | null
  created_at: string
}
interface Message {
  id: string
  request_id: string
  is_admin: boolean
  body: string
  created_at: string
}

const TOPICS = ['question', 'bug', 'channels', 'billing', 'feature', 'other'] as const
// Guides : clé de traduction + page de l'app concernée
const GUIDES: { key: string; to: string }[] = [
  { key: 'start', to: '/rooms' },
  { key: 'channels', to: '/rooms' },
  { key: 'messages', to: '/messages' },
  { key: 'housekeeping', to: '/housekeeping' },
  { key: 'sheet', to: '/planning' },
  { key: 'pro', to: '/settings?tab=subscription' },
]

const STATUS_STYLE = {
  open: 'bg-amber-50 text-amber-800 ring-amber-200',
  answered: 'bg-zellige-50 text-zellige-700 ring-zellige-50',
  closed: 'bg-stone-100 text-stone-500 ring-stone-200',
}

export function Support() {
  const { t } = useTranslation()
  const { property, session } = useApp()
  const [info, setInfo] = useState<SupportInfo | null>(null)
  const [requests, setRequests] = useState<Request[]>([])
  const [open, setOpen] = useState<string | null>('start')
  const [topic, setTopic] = useState<(typeof TOPICS)[number]>('question')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  // réponse du client sur un ticket : id du ticket -> texte
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [sendingId, setSendingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [s, r] = await Promise.all([
      supabase.from('platform_settings').select('value').eq('key', 'support').maybeSingle(),
      supabase.from('support_requests').select('*').order('created_at', { ascending: false }).limit(20),
    ])
    setInfo((s.data?.value as SupportInfo) ?? null)
    const reqs = (r.data ?? []) as Request[]
    setRequests(reqs)
    if (reqs.length) {
      const { data: m } = await supabase
        .from('support_messages')
        .select('*')
        .in(
          'request_id',
          reqs.map((x) => x.id),
        )
        .order('created_at')
      setMessages((m ?? []) as Message[])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function send(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const { error } = await supabase.from('support_requests').insert({
      property_id: property?.id ?? null,
      user_email: session?.user.email ?? null,
      topic,
      subject: subject.trim(),
      message: message.trim(),
      page: document.referrer ? new URL(document.referrer).pathname : null,
    })
    setBusy(false)
    if (error) return setMsg({ ok: false, text: error.message })
    setSubject('')
    setMessage('')
    setMsg({ ok: true, text: t('support.sent') })
    load()
  }

  async function followUp(e: FormEvent, req: Request) {
    e.preventDefault()
    const body = (drafts[req.id] ?? '').trim()
    if (!body) return
    setSendingId(req.id)
    const { error } = await supabase.from('support_messages').insert({ request_id: req.id, body, is_admin: false })
    setSendingId(null)
    if (error) return setMsg({ ok: false, text: error.message })
    setDrafts((d) => ({ ...d, [req.id]: '' }))
    load()
  }

  const wa = info?.whatsapp?.replace(/\D/g, '')

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('nav.support')}
        subtitle={t('support.subtitle')}
        actions={
          <button className="btn-primary" onClick={openTour}>
            🎓 {t('tour.replay')}
          </button>
        }
      />

      {/* Contact */}
      <div className="grid gap-4 md:grid-cols-3">
        <a
          className={`card flex items-center gap-4 transition motion-safe:hover:-translate-y-0.5 ${wa ? '' : 'pointer-events-none opacity-60'}`}
          href={wa ? `https://wa.me/${wa}?text=${encodeURIComponent(`RiadDesk — ${property?.name ?? ''}`)}` : undefined}
          target="_blank"
          rel="noreferrer"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#25D366] text-lg text-white">💬</span>
          <div>
            <div className="font-medium">WhatsApp</div>
            <div className="text-sm text-stone-500" dir="ltr">
              {info?.whatsapp || t('support.soon')}
            </div>
          </div>
        </a>
        <a
          className={`card flex items-center gap-4 transition motion-safe:hover:-translate-y-0.5 ${info?.email ? '' : 'pointer-events-none opacity-60'}`}
          href={info?.email ? `mailto:${info.email}` : undefined}
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-ink text-lg text-white">✉️</span>
          <div>
            <div className="font-medium">{t('auth.email')}</div>
            <div className="text-sm text-stone-500">{info?.email || t('support.soon')}</div>
          </div>
        </a>
        <div className="card flex items-center gap-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-sand-100 text-lg">🕘</span>
          <div>
            <div className="font-medium">{t('support.hours')}</div>
            <div className="text-sm text-stone-500">{info?.hours || '—'}</div>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        {/* Guides */}
        <section className="card p-0">
          <div className="border-b border-sand-100 p-5">
            <h2 className="font-display text-xl font-semibold">{t('support.guides')}</h2>
          </div>
          <ul className="divide-y divide-sand-100">
            {GUIDES.map((g) => (
              <li key={g.key}>
                <button className="flex w-full items-center gap-3 px-5 py-4 text-start" onClick={() => setOpen(open === g.key ? null : g.key)}>
                  <span className="flex-1 font-medium">{t(`support.g_${g.key}.title`)}</span>
                  <span className={`text-stone-400 transition ${open === g.key ? 'rotate-45' : ''}`}>+</span>
                </button>
                {open === g.key && (
                  <div className="px-5 pb-5">
                    <ol className="list-decimal space-y-1.5 ps-5 text-sm text-stone-600">
                      {(t(`support.g_${g.key}.steps`, { returnObjects: true }) as string[]).map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                    <Link to={g.to} className="mt-3 inline-block text-sm font-medium text-brand-600 hover:underline">
                      {t('support.open')} →
                    </Link>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        {/* Signaler un problème */}
        <form onSubmit={send} className="card space-y-4">
          <h2 className="font-display text-xl font-semibold">{t('support.formTitle')}</h2>
          <div className="flex flex-wrap gap-2">
            {TOPICS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setTopic(k)}
                className={`rounded-full px-3 py-1.5 text-xs ${topic === k ? 'bg-ink text-white' : 'bg-sand-100 text-stone-600 hover:bg-sand-200'}`}
              >
                {t(`support.topic_${k}`)}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="label">{t('support.subject')}</span>
            <input className="input" required minLength={3} maxLength={140} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">{t('support.message')}</span>
            <textarea
              className="input min-h-32"
              required
              minLength={5}
              maxLength={4000}
              placeholder={t('support.messagePh')}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
          {msg && <p className={`rounded-xl px-4 py-2 text-sm ${msg.ok ? 'bg-zellige-50 text-zellige-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
          <button className="btn-primary" disabled={busy}>
            {t('support.send')}
          </button>
        </form>
      </div>

      {/* Mes demandes */}
      {requests.length > 0 && (
        <section className="card p-0">
          <div className="eyebrow border-b border-sand-100 p-4">{t('support.myRequests')}</div>
          <ul className="divide-y divide-sand-100">
            {requests.map((r) => (
              <li key={r.id} className="space-y-1 px-5 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.subject}</span>
                  <span className="text-xs text-stone-400">
                    {t(`support.topic_${r.topic}`)} · {format(new Date(r.created_at), 'dd/MM/yyyy HH:mm')}
                  </span>
                  <span className={`chip ms-auto ${STATUS_STYLE[r.status]}`}>{t(`support.status_${r.status}`)}</span>
                </div>
                {/* Conversation */}
                <div className="space-y-2 pt-1">
                  <div className="max-w-[85%] rounded-xl bg-sand-100 px-3 py-2 whitespace-pre-line text-ink-soft">{r.message}</div>
                  {messages
                    .filter((m) => m.request_id === r.id)
                    .map((m) => (
                      <div
                        key={m.id}
                        className={`max-w-[85%] rounded-xl px-3 py-2 whitespace-pre-line ${m.is_admin ? 'ms-auto bg-zellige-50 text-zellige-700' : 'bg-sand-100 text-ink-soft'}`}
                      >
                        <div className="mb-0.5 text-[11px] opacity-70">
                          {m.is_admin ? t('support.team') : t('support.you')} · {format(new Date(m.created_at), 'dd/MM HH:mm')}
                        </div>
                        {m.body}
                      </div>
                    ))}
                </div>
                <form onSubmit={(e) => followUp(e, r)} className="flex flex-wrap items-end gap-2 pt-2">
                  <textarea
                    className="input min-h-11 flex-1"
                    rows={1}
                    maxLength={4000}
                    placeholder={r.status === 'closed' ? t('support.reopenPh') : t('support.followUpPh')}
                    value={drafts[r.id] ?? ''}
                    onChange={(e) => setDrafts((d) => ({ ...d, [r.id]: e.target.value }))}
                  />
                  <button
                    className="btn bg-zellige-500 px-4 py-2.5 text-white hover:bg-zellige-700"
                    disabled={sendingId === r.id || !(drafts[r.id] ?? '').trim()}
                  >
                    {t('support.followUp')}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
