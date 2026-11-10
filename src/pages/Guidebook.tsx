import QRCode from 'qrcode'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { guidebookUrl, PLACE_ICON, PLACE_KINDS, withDefaults, type GuidebookContent, type Place, type T3 } from '../lib/guidebook'
import { supabase } from '../lib/supabase'
import { LANGS, type Lang } from '../lib/types'

const LANG_LABEL: Record<Lang, string> = { fr: 'Français', en: 'English', ar: 'العربية' }

/** Éditeur du livret d'accueil (Wi-Fi, horaires, accès, règles, bonnes adresses) en FR / EN / AR */
export function Guidebook() {
  const { t } = useTranslation()
  const { property } = useApp()
  const [c, setC] = useState<GuidebookContent | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [published, setPublished] = useState(true)
  const [lang, setLang] = useState<Lang>('fr')
  const [qr, setQr] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    if (!property) return
    let { data } = await supabase.from('guidebooks').select('*').eq('property_id', property.id).maybeSingle()
    if (!data) {
      // premier passage : livret créé avec des textes par défaut
      const ins = await supabase.from('guidebooks').insert({ property_id: property.id, content: withDefaults(null, property.name) }).select('*').single()
      data = ins.data
    }
    if (!data) return
    setC(withDefaults(data.content, property.name))
    setToken(data.token)
    setPublished(data.published)
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  const url = token ? guidebookUrl(token) : null
  useEffect(() => {
    if (url) QRCode.toDataURL(url, { width: 480, margin: 1, color: { dark: '#2b3d35', light: '#ffffff' } }).then(setQr)
  }, [url])

  async function save() {
    if (!property || !c) return
    setBusy(true)
    const { error } = await supabase.from('guidebooks').update({ content: c, published }).eq('property_id', property.id)
    setBusy(false)
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: t('guide.saved') })
    setTimeout(() => setMsg(null), 2500)
  }

  if (!c) return <p className="text-stone-400">{t('common.loading')}</p>

  const set = <K extends keyof GuidebookContent>(k: K, v: GuidebookContent[K]) => setC({ ...c, [k]: v })
  const setT = (k: 'welcome' | 'breakfast' | 'access' | 'rules', v: string) => setC({ ...c, [k]: { ...c[k], [lang]: v } as T3 })
  const setPlace = (i: number, p: Partial<Place>) => set('places', c.places.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const field = (label: string, node: ReactNode, help?: string) => (
    <label className="block">
      <span className="label">{label}</span>
      {node}
      {help && <span className="mt-1 block text-xs text-stone-400">{help}</span>}
    </label>
  )
  const textT = (k: 'welcome' | 'breakfast' | 'access' | 'rules', rows = 3) => (
    <textarea className="input" rows={rows} dir={lang === 'ar' ? 'rtl' : 'ltr'} value={c[k][lang] ?? ''} onChange={(e) => setT(k, e.target.value)} />
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('guide.title')}
        subtitle={t('guide.subtitle')}
        actions={
          <button className="btn bg-zellige-500 px-5 py-2.5 text-white hover:bg-zellige-700" disabled={busy} onClick={save}>
            {busy ? t('common.loading') : t('common.save')}
          </button>
        }
      />
      {msg && <p className={`rounded-xl px-4 py-2.5 text-sm ${msg.ok ? 'bg-zellige-50 text-zellige-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {/* langue des textes */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-stone-500">{t('guide.textsIn')}</span>
            {LANGS.map((l) => (
              <button key={l} onClick={() => setLang(l)} className={`rounded-lg px-3 py-1.5 text-sm ${lang === l ? 'bg-ink text-sand-100' : 'bg-white text-ink-soft ring-1 ring-sand-200'}`}>
                {LANG_LABEL[l]}
                {!c.welcome[l] && <span className="ms-1 text-brand-500">•</span>}
              </button>
            ))}
          </div>

          <section className="card space-y-4">
            <div className="eyebrow">👋 {t('guide.welcome')}</div>
            {textT('welcome', 3)}
          </section>

          <section className="card grid gap-4 sm:grid-cols-2">
            <div className="eyebrow sm:col-span-2">📶 {t('guide.wifi')}</div>
            {field(t('guide.wifiName'), <input className="input" dir="ltr" value={c.wifi_name} onChange={(e) => set('wifi_name', e.target.value)} />)}
            {field(t('guide.wifiPassword'), <input className="input" dir="ltr" value={c.wifi_password} onChange={(e) => set('wifi_password', e.target.value)} />)}
          </section>

          <section className="card grid gap-4 sm:grid-cols-2">
            <div className="eyebrow sm:col-span-2">🕑 {t('guide.hours')}</div>
            {field(t('guide.checkin'), <input className="input" type="time" value={c.checkin_time} onChange={(e) => set('checkin_time', e.target.value)} />)}
            {field(t('guide.checkout'), <input className="input" type="time" value={c.checkout_time} onChange={(e) => set('checkout_time', e.target.value)} />)}
            <div className="sm:col-span-2">{field(`☕ ${t('guide.breakfast')}`, textT('breakfast', 2))}</div>
          </section>

          <section className="card space-y-4">
            <div className="eyebrow">🗺️ {t('guide.access')}</div>
            <div className="grid gap-4 sm:grid-cols-2">
              {field(t('guide.address'), <input className="input" value={c.address} onChange={(e) => set('address', e.target.value)} />)}
              {field(t('guide.mapUrl'), <input className="input" dir="ltr" placeholder="https://maps.app.goo.gl/…" value={c.map_url} onChange={(e) => set('map_url', e.target.value)} />, t('guide.mapHelp'))}
            </div>
            {field(t('guide.howToGet'), textT('access', 3))}
          </section>

          <section className="card space-y-4">
            <div className="eyebrow">📋 {t('guide.rules')}</div>
            {textT('rules', 3)}
          </section>

          <section className="card space-y-4">
            <div className="flex items-center">
              <div className="eyebrow me-auto">⭐ {t('guide.places')}</div>
              <button className="btn-ghost px-3 py-1.5 text-sm" onClick={() => set('places', [...c.places, { name: '', kind: 'restaurant', note: {}, map_url: '' }])}>
                + {t('guide.addPlace')}
              </button>
            </div>
            {c.places.length === 0 && <p className="text-sm text-stone-400">{t('guide.noPlaces')}</p>}
            {c.places.map((p, i) => (
              <div key={i} className="grid gap-3 rounded-xl border border-sand-200 p-3 sm:grid-cols-[150px_1fr_auto]">
                <select className="input" value={p.kind} onChange={(e) => setPlace(i, { kind: e.target.value as Place['kind'] })}>
                  {PLACE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {PLACE_ICON[k]} {t(`guide.kind_${k}`)}
                    </option>
                  ))}
                </select>
                <input className="input" placeholder={t('guide.placeName')} value={p.name} onChange={(e) => setPlace(i, { name: e.target.value })} />
                <button className="text-sm text-red-600 hover:underline" onClick={() => set('places', c.places.filter((_, j) => j !== i))}>
                  {t('common.delete')}
                </button>
                <input
                  className="input sm:col-span-2"
                  dir={lang === 'ar' ? 'rtl' : 'ltr'}
                  placeholder={t('guide.placeNote')}
                  value={p.note[lang] ?? ''}
                  onChange={(e) => setPlace(i, { note: { ...p.note, [lang]: e.target.value } })}
                />
                <input className="input" dir="ltr" placeholder="Google Maps" value={p.map_url} onChange={(e) => setPlace(i, { map_url: e.target.value })} />
              </div>
            ))}
          </section>
        </div>

        {/* lien, QR code, publication */}
        <aside className="card h-fit space-y-4 lg:sticky lg:top-6">
          <div className="eyebrow">🔗 {t('guide.share')}</div>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>{published ? t('guide.published') : t('guide.unpublished')}</span>
            <button
              type="button"
              aria-pressed={published}
              onClick={() => setPublished(!published)}
              className={`relative h-6 w-11 shrink-0 rounded-full transition ${published ? 'bg-zellige-500' : 'bg-sand-200'}`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${published ? 'start-[22px]' : 'start-0.5'}`} />
            </button>
          </label>
          {qr && <img src={qr} alt="QR code" className="mx-auto w-44 rounded-xl" />}
          {url && (
            <>
              <div className="rounded-lg bg-sand-50 px-3 py-2 font-mono text-[11px] break-all text-stone-600" dir="ltr">
                {url}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  className="btn-ghost py-2 text-sm"
                  onClick={async () => {
                    await navigator.clipboard.writeText(url)
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1500)
                  }}
                >
                  {copied ? '✓' : t('common.copy')}
                </button>
                <a href={url} target="_blank" rel="noreferrer" className="btn-primary py-2 text-sm">
                  {t('guide.preview')}
                </a>
              </div>
            </>
          )}
          <p className="rounded-xl bg-sand-50 p-3 text-xs text-stone-600">{t('guide.howToShare')}</p>
        </aside>
      </div>
    </div>
  )
}
