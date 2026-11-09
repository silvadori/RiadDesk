import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import { LANGS, type Lang } from '../lib/types'

export function Onboarding() {
  const { t, i18n } = useTranslation()
  const { reloadProperties, setPropertyId } = useApp()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [city, setCity] = useState('Marrakech')
  const [whatsapp, setWhatsapp] = useState('+212')
  const [language, setLanguage] = useState<Lang>((i18n.language as Lang) ?? 'fr')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { data, error } = await supabase.rpc('create_property', {
      p_name: name,
      p_city: city,
      p_whatsapp: whatsapp,
      p_language: language,
    })
    if (error) {
      setError(error.message)
      setBusy(false)
      return
    }
    setPropertyId(data as string)
    await reloadProperties()
    // pack Pro choisi sur la landing page : direction la page Abonnement
    if (localStorage.getItem('wantedPlan') === 'pro') {
      localStorage.removeItem('wantedPlan')
      navigate('/settings?tab=subscription')
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-50 p-4">
      <form onSubmit={submit} className="card w-full max-w-md space-y-4">
        <h1 className="text-xl font-semibold">{t('onboarding.title')}</h1>
        <div>
          <label className="label">{t('onboarding.name')}</label>
          <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Riad Dar El Assafir" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">{t('onboarding.city')}</label>
            <input className="input" value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div>
            <label className="label">{t('onboarding.language')}</label>
            <select className="input" value={language} onChange={(e) => setLanguage(e.target.value as Lang)}>
              {LANGS.map((l) => (
                <option key={l} value={l}>
                  {t(`lang.${l}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label">{t('onboarding.whatsapp')}</label>
          <input className="input" dir="ltr" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>
          {t('onboarding.create')}
        </button>
      </form>
    </div>
  )
}
