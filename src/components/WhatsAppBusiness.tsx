import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'

/** Modèles Meta à créer et faire approuver (voir docs/whatsapp-business-setup.md) */
const TEMPLATES = [
  { key: 'confirmation', name: 'riadivo_confirmation_reservation', params: '1 prénom · 2 riad · 3 arrivée · 4 départ' },
  { key: 'reminder', name: 'riadivo_rappel_enregistrement', params: '1 prénom · 2 riad · 3 arrivée · 4 lien d’enregistrement' },
  { key: 'welcome', name: 'riadivo_bienvenue', params: '1 prénom · 2 riad · 3 lien d’enregistrement' },
  { key: 'review', name: 'riadivo_demande_avis', params: '1 prénom · 2 riad · 3 lien d’avis' },
] as const

/**
 * Paramètres → Notifications : WhatsApp Business voyageurs.
 * Active les messages automatiques aux voyageurs (confirmation, rappel
 * d'enregistrement, bienvenue, demande d'avis). Indépendant des alertes
 * propriétaire (WhatsAppAlerts). Nécessite côté Meta : modèles approuvés
 * et secrets Supabase (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID).
 */
export function WhatsAppBusiness() {
  const { t } = useTranslation()
  const { property, reloadProperties } = useApp()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [phoneNumberId, setPhoneNumberId] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!property) return
    setEnabled(!!property.whatsapp_enabled)
    setPhoneNumberId(property.whatsapp_phone_number_id ?? '')
  }, [property])

  async function save(patch: { whatsapp_enabled?: boolean; whatsapp_phone_number_id?: string | null } = {}) {
    if (!property || enabled === null) return
    const next = {
      whatsapp_enabled: patch.whatsapp_enabled ?? enabled,
      whatsapp_phone_number_id: (patch.whatsapp_phone_number_id !== undefined ? patch.whatsapp_phone_number_id : phoneNumberId.trim()) || null,
    }
    const { error } = await supabase.from('properties').update(next).eq('id', property.id)
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: t('settings.whatsapp.saved') })
    if (!error) {
      setEnabled(next.whatsapp_enabled)
      reloadProperties()
    }
  }

  if (!property || enabled === null) return null
  return (
    <section className="card mt-6 space-y-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#25D366]/15 text-xl">🧳</span>
        <div className="flex-1">
          <h2 className="section-title">{t('settings.whatsapp.title')}</h2>
          <p className="text-sm text-stone-500">{t('settings.whatsapp.help')}</p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={enabled} onChange={(e) => save({ whatsapp_enabled: e.target.checked })} />
          {enabled ? t('settings.whatsapp.on') : t('settings.whatsapp.off')}
        </label>
      </div>

      <div className="max-w-md">
        <label className="label">{t('settings.whatsapp.phoneNumberId')}</label>
        <input
          className="input"
          dir="ltr"
          inputMode="numeric"
          placeholder="123456789012345"
          value={phoneNumberId}
          onChange={(e) => setPhoneNumberId(e.target.value.replace(/\D/g, ''))}
          onBlur={() => save()}
        />
        <p className="mt-1 text-xs text-stone-500">{t('settings.whatsapp.phoneNumberIdHelp')}</p>
      </div>

      <div className="rounded-xl bg-sand-50 p-3 text-xs leading-relaxed text-stone-600">
        <p className="font-medium text-stone-700">{t('settings.whatsapp.setupTitle')}</p>
        <p>{t('settings.whatsapp.setupHelp')}</p>
      </div>

      <div>
        <div className="eyebrow mb-1">{t('settings.whatsapp.templates')}</div>
        <ul className="divide-y divide-sand-100 text-sm">
          {TEMPLATES.map((tpl) => (
            <li key={tpl.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
              <span className="font-medium">{t(`settings.whatsapp.tpl_${tpl.key}`)}</span>
              <code className="text-xs text-stone-500" dir="ltr">{tpl.name}</code>
              <span className="w-full text-xs text-stone-400">{tpl.params}</span>
            </li>
          ))}
        </ul>
      </div>

      {msg && <p className={`rounded-xl px-4 py-2 text-sm ${msg.ok ? 'bg-zellige-50 text-zellige-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
    </section>
  )
}
