import { addDays, format } from 'date-fns'
import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo } from '../components/Layout'
import { iso } from '../lib/dates'
import { supabase } from '../lib/supabase'
import type { Lang } from '../lib/types'

interface SiteInfo {
  name: string
  city: string
  whatsapp: string | null
  title: string | null
  tagline: string | null
  description: string | null
  hero_url: string | null
  email: string | null
  phone: string | null
  rooms: { id: string; name: string; capacity: number; price: number }[]
}
interface Quote {
  room_id: string
  name: string
  capacity: number
  nights: number
  total_mad: number
}

export function PublicSite() {
  const { slug = '' } = useParams()
  const { t, i18n } = useTranslation()
  const [info, setInfo] = useState<SiteInfo | null | undefined>(undefined)
  const [checkIn, setCheckIn] = useState(iso(addDays(new Date(), 7)))
  const [checkOut, setCheckOut] = useState(iso(addDays(new Date(), 10)))
  const [guests, setGuests] = useState(2)
  const [quotes, setQuotes] = useState<Quote[] | null>(null)
  const [picked, setPicked] = useState<Quote | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [notes, setNotes] = useState('')
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.rpc('site_info', { p_slug: slug }).then(({ data }) => {
      setInfo((data as SiteInfo) ?? null)
      if (data) document.title = (data as SiteInfo).title || (data as SiteInfo).name
    })
  }, [slug])

  async function search(e: FormEvent) {
    e.preventDefault()
    setPicked(null)
    setError(null)
    const { data, error } = await supabase.rpc('site_quote', { p_slug: slug, p_check_in: checkIn, p_check_out: checkOut, p_guests: guests })
    if (error) return setError(error.message)
    setQuotes(data ?? [])
  }

  async function book(e: FormEvent) {
    e.preventDefault()
    if (!picked) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('site_book', {
      p_slug: slug,
      p_room: picked.room_id,
      p_check_in: checkIn,
      p_check_out: checkOut,
      p_guests: guests,
      p_name: name,
      p_email: email,
      p_phone: phone,
      p_language: (['fr', 'ar', 'en'].includes(i18n.language) ? i18n.language : 'fr') as Lang,
      p_notes: notes,
    })
    setBusy(false)
    if (error) return setError(error.message.includes('available') || error.code === '23P01' ? t('site.noneAvailable') : error.message)
    setDone(true)
  }

  if (info === undefined) return <div className="flex min-h-screen items-center justify-center text-stone-400">{t('common.loading')}</div>
  if (info === null)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-sand-50 p-6 text-center">
        <Logo className="h-10 w-10" />
        <p className="text-stone-600">{t('site.notFound')}</p>
      </div>
    )

  return (
    <div className="min-h-screen bg-sand-50">
      <header className="relative h-[62vh] min-h-[420px] overflow-hidden bg-ink text-white">
        {info.hero_url && <img src={info.hero_url} alt="" className="absolute inset-0 h-full w-full object-cover" />}
        <div className="absolute inset-0 bg-gradient-to-b from-black/30 via-black/20 to-black/75" />
        <div className="relative mx-auto flex h-full max-w-6xl flex-col px-6 py-6">
          <div className="flex items-center justify-between">
            <div className="font-display text-lg font-semibold">{info.name}</div>
            <LanguageSwitcher />
          </div>
          <div className="mt-auto max-w-2xl pb-24">
            <div className="text-[13px] font-bold tracking-[0.08em] uppercase text-white/80">{info.city}</div>
            <h1 className="mt-2 font-display text-5xl leading-tight font-semibold md:text-6xl">{info.title || info.name}</h1>
            {info.tagline && <p className="mt-3 text-lg text-white/85">{info.tagline}</p>}
          </div>
        </div>
      </header>

      <main className="relative mx-auto -mt-16 max-w-6xl space-y-12 px-6 pb-16">
        <form onSubmit={search} className="grid gap-3 rounded-2xl bg-white p-4 shadow-xl md:grid-cols-[1fr_1fr_140px_auto] md:items-end">
          <div>
            <label className="label">{t('site.checkIn')}</label>
            <input className="input" type="date" required min={iso(new Date())} value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
          </div>
          <div>
            <label className="label">{t('site.checkOut')}</label>
            <input className="input" type="date" required min={checkIn} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
          </div>
          <div>
            <label className="label">{t('site.guests')}</label>
            <input className="input" type="number" min={1} max={12} value={guests} onChange={(e) => setGuests(Number(e.target.value))} />
          </div>
          <button className="btn-brand h-[42px]">{t('site.search')}</button>
        </form>

        {done ? (
          <div className="card mx-auto max-w-xl space-y-2 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-zellige-500 text-xl text-white">✓</div>
            <h2 className="font-display text-2xl font-semibold">{t('site.thanks')}</h2>
            <p className="text-sm text-stone-600">{t('site.thanksDetail')}</p>
          </div>
        ) : quotes ? (
          <section className="space-y-4">
            <h2 className="font-display text-2xl font-semibold">{quotes.length ? t('site.available', { count: quotes.length }) : t('site.noneAvailable')}</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {quotes.map((q) => (
                <div key={q.room_id} className={`card flex items-center gap-4 ${picked?.room_id === q.room_id ? 'ring-2 ring-brand-500' : ''}`}>
                  <div className="flex-1">
                    <div className="font-medium">{q.name}</div>
                    <div className="text-xs text-stone-500">
                      {t('site.upTo', { count: q.capacity })} · {t('site.nights', { count: q.nights })}
                    </div>
                  </div>
                  <div className="text-end">
                    <div className="font-display text-xl font-semibold tabular-nums">{Math.round(Number(q.total_mad)).toLocaleString('fr-FR')} MAD</div>
                    <button className="btn-primary mt-1 px-3 py-1.5 text-xs" onClick={() => setPicked(q)}>
                      {t('site.book')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {picked && (
              <form onSubmit={book} className="card grid gap-3 md:grid-cols-3">
                <div className="md:col-span-3">
                  <h3 className="font-display text-xl font-semibold">{t('site.yourDetails')}</h3>
                  <p className="text-sm text-stone-500">
                    {picked.name} · {format(new Date(checkIn), 'dd/MM')} → {format(new Date(checkOut), 'dd/MM/yyyy')} · {Math.round(Number(picked.total_mad)).toLocaleString('fr-FR')} MAD
                  </p>
                </div>
                <input className="input" required minLength={2} placeholder={t('site.name')} value={name} onChange={(e) => setName(e.target.value)} />
                <input className="input" required type="email" dir="ltr" autoComplete="email" placeholder={t('auth.email')} value={email} onChange={(e) => setEmail(e.target.value)} />
                <input className="input" dir="ltr" placeholder={t('reservation.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} />
                <textarea className="input md:col-span-3" rows={2} placeholder={t('site.notes')} value={notes} onChange={(e) => setNotes(e.target.value)} />
                {error && <p className="text-sm text-red-600 md:col-span-3">{error}</p>}
                <button className="btn-brand md:col-span-3 md:justify-self-start" disabled={busy}>
                  {t('site.confirm')}
                </button>
              </form>
            )}
          </section>
        ) : null}
        {error && !picked && <p className="text-sm text-red-600">{error}</p>}

        {info.description && <p className="mx-auto max-w-3xl text-center text-lg leading-relaxed whitespace-pre-line text-stone-700">{info.description}</p>}

        <section>
          <h2 className="mb-4 font-display text-3xl font-semibold">{t('site.rooms')}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {info.rooms.map((r) => (
              <div key={r.id} className="card">
                <div className="mb-3 flex h-24 items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 to-sand-100">
                  <svg viewBox="0 0 32 32" className="h-10 w-10 text-brand-500" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M9 25V15a7 7 0 0114 0v10" />
                  </svg>
                </div>
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-stone-500">{t('site.upTo', { count: r.capacity })}</div>
                <div className="mt-2 text-sm">
                  {t('site.from')} <span className="font-semibold">{Number(r.price)} MAD</span> {t('site.perNight')}
                </div>
              </div>
            ))}
          </div>
        </section>

        <footer className="flex flex-wrap items-center gap-4 border-t border-sand-200 pt-6 text-sm text-stone-600">
          <span className="font-medium">{t('site.contact')}</span>
          {info.phone && (
            <a className="hover:underline" dir="ltr" href={`https://wa.me/${info.phone.replace(/\D/g, '')}`}>
              WhatsApp {info.phone}
            </a>
          )}
          {info.email && (
            <a className="hover:underline" href={`mailto:${info.email}`}>
              {info.email}
            </a>
          )}
          <span className="ms-auto text-xs text-stone-400">{t('site.poweredBy')}</span>
        </footer>
      </main>
    </div>
  )
}
