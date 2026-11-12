import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../lib/AppContext'
import { dateLocale } from '../lib/dates'
import { supabase } from '../lib/supabase'

interface Settings {
  property_id: string
  enabled: boolean
  phone: string | null
  notify_maintenance: boolean
}
interface LogRow {
  id: string
  event: string
  status: 'sent' | 'error'
  detail: string | null
  created_at: string
}

/** Numéro au format international sans « + » ni espaces (06… → 2126…) */
export function normalizePhone(raw: string) {
  let d = raw.replace(/\D/g, '').replace(/^00/, '')
  if (/^0[5-7]\d{8}$/.test(d)) d = `212${d.slice(1)}`
  return d
}

/** Paramètres → Notifications : alertes WhatsApp du propriétaire (nouvelle panne) */
export function WhatsAppAlerts() {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const [s, setS] = useState<Settings | null>(null)
  const [phone, setPhone] = useState('')
  const [log, setLog] = useState<LogRow[]>([])
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const locale = dateLocale(i18n.language)

  const load = useCallback(async () => {
    if (!property) return
    const [{ data }, { data: lg }] = await Promise.all([
      supabase.from('whatsapp_settings').select('*').eq('property_id', property.id).maybeSingle(),
      supabase.from('whatsapp_log').select('*').eq('property_id', property.id).order('created_at', { ascending: false }).limit(5),
    ])
    const row = (data as Settings | null) ?? { property_id: property.id, enabled: false, phone: null, notify_maintenance: true }
    setS(row)
    setPhone(row.phone ? `+${row.phone}` : property.whatsapp_phone ?? '')
    setLog((lg ?? []) as LogRow[])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  async function save(patch: Partial<Settings> = {}) {
    if (!property || !s) return
    const p = normalizePhone(phone)
    if (p && !/^[1-9]\d{7,14}$/.test(p)) return setMsg({ ok: false, text: t('wa.badPhone') })
    const next = { ...s, ...patch, phone: p || null }
    if (next.enabled && !next.phone) return setMsg({ ok: false, text: t('wa.needPhone') })
    const { error } = await supabase.from('whatsapp_settings').upsert({ ...next, updated_at: new Date().toISOString() })
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: t('wa.saved') })
    if (!error) load()
  }

  async function test() {
    if (!property) return
    await save()
    const { error } = await supabase.rpc('whatsapp_test', { p_property: property.id })
    setMsg(error ? { ok: false, text: error.message.includes('no phone') ? t('wa.needPhone') : error.message } : { ok: true, text: t('wa.testSent') })
    // le résultat de l'envoi arrive dans le journal quelques secondes plus tard
    setTimeout(load, 4000)
  }

  if (!s) return null
  return (
    <section className="card mt-6 space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#25D366]/15 text-xl">💬</span>
        <div className="flex-1">
          <h2 className="section-title">{t('wa.title')}</h2>
          <p className="text-sm text-stone-500">{t('wa.help')}</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={s.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
          {s.enabled ? t('wa.on') : t('wa.off')}
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <label className="label">{t('wa.phone')}</label>
          <input className="input" dir="ltr" placeholder="+212 6 12 34 56 78" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => save()} />
        </div>
        <button className="btn-ghost" onClick={test}>
          {t('wa.test')}
        </button>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={s.notify_maintenance} onChange={(e) => save({ notify_maintenance: e.target.checked })} />
        🔧 {t('wa.eventMaintenance')}
      </label>

      {msg && <p className={`rounded-xl px-4 py-2 text-sm ${msg.ok ? 'bg-zellige-50 text-zellige-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

      {log.length > 0 && (
        <div>
          <div className="eyebrow mb-1">{t('wa.log')}</div>
          <ul className="divide-y divide-sand-100 text-sm">
            {log.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-2 py-1.5">
                <span className={l.status === 'sent' ? 'text-zellige-700' : 'text-red-600'}>{l.status === 'sent' ? '✓' : '✕'}</span>
                <span className="text-xs text-stone-500">{format(parseISO(l.created_at), 'd MMM HH:mm', { locale })}</span>
                <span className="min-w-0 flex-1 truncate text-ink-soft">{l.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
