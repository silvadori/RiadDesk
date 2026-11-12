import { money } from '../lib/services'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams, useSearchParams } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo } from '../components/Layout'
import { pick, PLACE_ICON, PLACE_KINDS, withDefaults, type GuidebookContent } from '../lib/guidebook'
import { SERVICE_ICON, type ServiceKind } from '../lib/services'
import { supabase } from '../lib/supabase'

interface Data {
  property: string
  city: string | null
  whatsapp: string | null
  content: GuidebookContent
  services: PublicService[]
  currency?: 'MAD' | 'EUR'
}
interface PublicService {
  id: string
  kind: ServiceKind
  name: Record<string, string>
  description: Record<string, string>
  price_mad: number
  per_person: boolean
}

/** Livret d'accueil vu par le voyageur (sans compte, via le lien secret) */
export function GuidebookPublic() {
  const { token = '' } = useParams()
  const [params] = useSearchParams()
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [copied, setCopied] = useState(false)
  const lang = i18n.language.slice(0, 2)
  const guest = params.get('n')

  // langue demandée dans le lien (?lang=en), une seule fois
  useEffect(() => {
    const l = params.get('lang')
    if (l && ['fr', 'en', 'ar'].includes(l)) {
      // affichage dans la langue du voyageur, sans changer la langue mémorisée de l'appareil
      const saved = localStorage.getItem('lang')
      i18n.changeLanguage(l).then(() => saved && localStorage.setItem('lang', saved))
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    supabase.rpc('guidebook_public', { p_token: token }).then(({ data }) => {
      const d = data as Data | null
      setData(d ? { ...d, content: withDefaults(d.content, d.property) } : null)
    })
  }, [token])

  useEffect(() => {
    if (data) document.title = `${data.property} · ${t('guide.publicTitle')}`
  }, [data, t])

  if (data === undefined) return <div className="flex min-h-screen items-center justify-center text-stone-400">{t('common.loading')}</div>
  if (data === null)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-sand-100 p-8 text-center">
        <Logo className="h-12 w-12" />
        <p className="text-stone-600">{t('guide.notFound')}</p>
      </div>
    )

  const c = data.content
  const wa = data.whatsapp?.replace(/\D/g, '')
  const card = (icon: string, title: string, body: ReactNode) => (
    <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-sand-200/70">
      <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold text-ink">
        <span>{icon}</span>
        {title}
      </h2>
      {body}
    </section>
  )
  const para = (s: string) => s && <p className="text-[15px] leading-relaxed whitespace-pre-line text-ink-soft">{s}</p>

  return (
    <div className="min-h-screen bg-sand-100 pb-12">
      <header className="bg-ink px-5 pt-5 pb-10 text-sand-100">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <span className="text-xs tracking-[0.14em] text-sand-200/80 uppercase">{t('guide.publicTitle')}</span>
          <div className="ms-auto text-ink">
            <LanguageSwitcher />
          </div>
        </div>
        <div className="mx-auto mt-6 max-w-xl">
          <h1 className="font-display text-3xl leading-tight font-semibold">{guest ? t('guide.helloGuest', { name: guest }) : t('guide.hello')}</h1>
          <p className="mt-1 text-sand-200/90">
            {data.property}
            {data.city ? ` · ${data.city}` : ''}
          </p>
        </div>
      </header>

      <main className="mx-auto -mt-6 max-w-xl space-y-4 px-4">
        {pick(c.welcome, lang) && <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-sand-200/70">{para(pick(c.welcome, lang))}</section>}

        {(c.wifi_name || c.wifi_password) &&
          card(
            '📶',
            t('guide.wifi'),
            <div className="space-y-2">
              {c.wifi_name && (
                <div className="flex justify-between gap-3 text-[15px]">
                  <span className="text-stone-500">{t('guide.wifiName')}</span>
                  <span className="font-semibold text-ink" dir="ltr">
                    {c.wifi_name}
                  </span>
                </div>
              )}
              {c.wifi_password && (
                <div className="flex items-center justify-between gap-3 text-[15px]">
                  <span className="text-stone-500">{t('guide.wifiPassword')}</span>
                  <button
                    className="rounded-lg bg-sand-100 px-3 py-1.5 font-mono font-semibold text-ink"
                    dir="ltr"
                    onClick={async () => {
                      await navigator.clipboard.writeText(c.wifi_password)
                      setCopied(true)
                      setTimeout(() => setCopied(false), 1500)
                    }}
                  >
                    {c.wifi_password} {copied ? '✓' : '⧉'}
                  </button>
                </div>
              )}
            </div>,
          )}

        {card(
          '🕑',
          t('guide.hours'),
          <div className="space-y-2 text-[15px]">
            <div className="flex justify-between">
              <span className="text-stone-500">{t('guide.checkin')}</span>
              <span className="font-semibold text-ink">{t('guide.from', { time: c.checkin_time })}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">{t('guide.checkout')}</span>
              <span className="font-semibold text-ink">{t('guide.until', { time: c.checkout_time })}</span>
            </div>
            {pick(c.breakfast, lang) && (
              <div className="border-t border-sand-100 pt-2">
                <div className="text-stone-500">☕ {t('guide.breakfast')}</div>
                {para(pick(c.breakfast, lang))}
              </div>
            )}
          </div>,
        )}

        {(c.address || c.map_url || pick(c.access, lang)) &&
          card(
            '🗺️',
            t('guide.access'),
            <div className="space-y-3">
              {c.address && <p className="font-medium text-ink">{c.address}</p>}
              {para(pick(c.access, lang))}
              {c.map_url && (
                <a href={c.map_url} target="_blank" rel="noreferrer" className="btn-primary w-full py-3">
                  📍 {t('guide.openMap')}
                </a>
              )}
            </div>,
          )}

        {pick(c.rules, lang) && card('📋', t('guide.rules'), para(pick(c.rules, lang)))}

        {c.places.filter((p) => p.name.trim()).length > 0 &&
          card(
            '⭐',
            t('guide.places'),
            <ul className="divide-y divide-sand-100">
              {[...c.places]
                .filter((p) => p.name.trim())
                .sort((a, b) => PLACE_KINDS.indexOf(a.kind) - PLACE_KINDS.indexOf(b.kind))
                .map((p, i) => (
                  <li key={i} className="flex gap-3 py-3">
                    <span className="text-xl">{PLACE_ICON[p.kind]}</span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-ink">{p.name}</div>
                      <div className="text-xs text-stone-400">{t(`guide.kind_${p.kind}`)}</div>
                      {pick(p.note, lang) && <p className="mt-1 text-sm text-ink-soft">{pick(p.note, lang)}</p>}
                    </div>
                    {p.map_url && (
                      <a
                        href={p.map_url}
                        target="_blank"
                        rel="noreferrer"
                        className="self-center rounded-lg bg-sand-100 px-3 py-1.5 text-xs font-medium text-ink"
                      >
                        📍 {t('guide.map')}
                      </a>
                    )}
                  </li>
                ))}
            </ul>,
          )}

        {(data.services ?? []).length > 0 &&
          card(
            '✨',
            t('guide.services'),
            <div className="space-y-3">
              <p className="text-sm text-stone-500">{t('guide.servicesHelp')}</p>
              {data.services.map((sv) => (
                <ServiceItem key={sv.id} sv={sv} cur={data.currency ?? 'MAD'} lang={lang} token={token} reservation={params.get('r')} guest={guest} />
              ))}
            </div>,
          )}

        {wa && (
          <a
            href={`https://wa.me/${wa}?text=${encodeURIComponent(guest ? `${t('guide.waHello')} — ${guest}` : t('guide.waHello'))}`}
            target="_blank"
            rel="noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] py-4 text-base font-semibold text-white shadow-sm"
          >
            💬 {t('guide.contactUs')}
          </a>
        )}

        <p className="pt-4 text-center text-xs text-stone-400">{data.property} · RiadDesk</p>
      </main>
    </div>
  )
}

/** Un service du livret, avec son formulaire de demande */
function ServiceItem({
  sv,
  cur,
  lang,
  token,
  reservation,
  guest,
}: {
  sv: PublicService
  cur: 'MAD' | 'EUR'
  lang: string
  token: string
  reservation: string | null
  guest: string | null
}) {
  const { t } = useTranslation()
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(guest ?? '')
  const [contact, setContact] = useState('')
  const [date, setDate] = useState(tomorrow)
  const [time, setTime] = useState('')
  const [persons, setPersons] = useState(2)
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const total = sv.price_mad * (sv.per_person ? persons : 1)

  async function send() {
    setState('sending')
    const { error } = await supabase.rpc('guidebook_order', {
      p_token: token,
      p_service: sv.id,
      p_reservation: reservation && /^[0-9a-f-]{36}$/.test(reservation) ? reservation : null,
      p_name: name,
      p_contact: contact,
      p_date: date || null,
      p_time: time,
      p_persons: persons,
      p_note: note,
    })
    setState(error ? 'error' : 'sent')
  }

  return (
    <div className="rounded-xl border border-sand-200 p-3">
      <div className="flex gap-3">
        <span className="text-2xl">{SERVICE_ICON[sv.kind] ?? '✨'}</span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-ink">{pick(sv.name, lang)}</div>
          {pick(sv.description, lang) && <p className="text-sm text-ink-soft">{pick(sv.description, lang)}</p>}
          <div className="mt-1 text-sm font-semibold text-brand-600">
            {money(sv.price_mad, cur)} {sv.per_person ? t('guide.perPerson') : ''}
          </div>
        </div>
      </div>
      {state === 'sent' ? (
        <p className="mt-3 rounded-lg bg-zellige-50 px-3 py-2 text-sm text-zellige-700">✓ {t('guide.orderSent')}</p>
      ) : !open ? (
        <button className="btn-primary mt-3 w-full py-2.5" onClick={() => setOpen(true)}>
          {t('guide.book')}
        </button>
      ) : (
        <div className="mt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2">
              <span className="label">{t('guide.yourName')}</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              <span className="label">{t('guide.date')}</span>
              <input className="input" type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label>
              <span className="label">{t('guide.time')}</span>
              <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
            <label>
              <span className="label">{t('guide.persons')}</span>
              <input className="input" type="number" min={1} max={50} value={persons} onChange={(e) => setPersons(Math.max(1, Number(e.target.value)))} />
            </label>
            <label>
              <span className="label">{t('guide.phone')}</span>
              <input className="input" type="tel" dir="ltr" placeholder="+33…" value={contact} onChange={(e) => setContact(e.target.value)} />
            </label>
            <label className="col-span-2">
              <span className="label">{t('guide.note')}</span>
              <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>
          {state === 'error' && <p className="text-sm text-red-700">{t('guide.orderError')}</p>}
          <button
            className="btn w-full bg-brand-500 py-3 text-white hover:bg-brand-600"
            disabled={state === 'sending' || name.trim().length < 2}
            onClick={send}
          >
            {state === 'sending' ? t('common.loading') : t('guide.sendOrder', { total: money(total, cur) })}
          </button>
          <p className="text-center text-xs text-stone-400">{t('guide.payOnSite')}</p>
        </div>
      )}
    </div>
  )
}
