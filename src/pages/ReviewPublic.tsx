import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams, useSearchParams } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo } from '../components/Layout'
import { orderedPlatforms, PLATFORM_COLOR, PLATFORM_LABEL, REVIEW_DETAILS, type ReviewDetail, type ReviewPlatform } from '../lib/reviews'
import { supabase } from '../lib/supabase'

interface Data {
  property: string
  city: string | null
  whatsapp: string | null
  threshold: number
  guest: string
  source: string | null
  links: Partial<Record<ReviewPlatform, string | null>>
  review: { rating: number; comment: string | null; details: Partial<Record<ReviewDetail, number>> } | null
}

/** Étoiles cliquables */
function Stars({ value, onChange, size = 'lg' }: { value: number; onChange: (n: number) => void; size?: 'lg' | 'sm' }) {
  const [hover, setHover] = useState(0)
  const shown = hover || value
  return (
    <div className="flex gap-1" dir="ltr" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n}/5`}
          onMouseEnter={() => setHover(n)}
          onClick={() => onChange(n)}
          className={`leading-none transition-transform motion-safe:hover:scale-110 ${size === 'lg' ? 'text-[44px]' : 'text-2xl'} ${n <= shown ? 'text-ochre-500' : 'text-sand-200'}`}
        >
          ★
        </button>
      ))}
    </div>
  )
}

/** Page de notation du voyageur (sans compte, via son lien personnel) */
export function ReviewPublic() {
  const { token = '' } = useParams()
  const [params] = useSearchParams()
  const reservation = params.get('r') ?? ''
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [rating, setRating] = useState(0)
  const [details, setDetails] = useState<Partial<Record<ReviewDetail, number>>>({})
  const [comment, setComment] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<'positive' | 'negative' | null>(null)

  // langue du voyageur demandée dans le lien (?lang=en), sans changer la langue mémorisée de l'appareil
  useEffect(() => {
    const l = params.get('lang')
    if (l && ['fr', 'en', 'ar'].includes(l)) {
      const saved = localStorage.getItem('lang')
      i18n.changeLanguage(l).then(() => saved && localStorage.setItem('lang', saved))
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!/^[0-9a-f-]{36}$/i.test(reservation)) return setData(null)
    supabase.rpc('review_public', { p_token: token, p_reservation: reservation }).then(({ data }) => {
      const d = data as Data | null
      setData(d)
      if (d?.review) {
        setRating(d.review.rating)
        setComment(d.review.comment ?? '')
        setDetails(d.review.details ?? {})
        setResult(d.review.rating >= d.threshold ? 'positive' : 'negative')
      }
    })
  }, [token, reservation])

  useEffect(() => {
    if (data) document.title = `${data.property} · ${t('review.pageTitle')}`
  }, [data, t])

  if (data === undefined) return <div className="flex min-h-screen items-center justify-center text-stone-400">{t('common.loading')}</div>
  if (data === null)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-sand-100 p-8 text-center">
        <Logo className="h-12 w-12" />
        <p className="text-stone-600">{t('review.notFound')}</p>
      </div>
    )

  async function submit() {
    if (!rating) return
    setSending(true)
    setError(null)
    const { data: res, error } = await supabase.rpc('review_submit', {
      p_token: token,
      p_reservation: reservation,
      p_rating: rating,
      p_comment: comment,
      p_details: details,
    })
    setSending(false)
    if (error) return setError(error.message.includes('stay not started') ? t('review.notStarted') : error.message.includes('locked') ? t('review.locked') : t('review.error'))
    setResult((res as { positive: boolean }).positive ? 'positive' : 'negative')
  }

  const platforms = orderedPlatforms(data.links, data.source)
  const openPlatform = (p: ReviewPlatform) => {
    supabase.rpc('review_clicked', { p_token: token, p_reservation: reservation, p_platform: p })
    window.open(data.links[p]!, '_blank', 'noopener')
  }
  const wa = data.whatsapp?.replace(/\D/g, '')
  const card = 'rounded-2xl bg-white p-6 shadow-sm ring-1 ring-sand-200/70'

  return (
    <div className="min-h-screen bg-sand-100 pb-12">
      <header className="bg-ink px-5 pt-5 pb-10 text-sand-100">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <span className="text-xs tracking-[0.14em] text-sand-200/80 uppercase">{data.property}</span>
          <div className="ms-auto text-ink">
            <LanguageSwitcher />
          </div>
        </div>
        <div className="mx-auto mt-6 max-w-xl">
          <h1 className="font-display text-3xl leading-tight font-semibold">{data.guest ? t('review.helloGuest', { name: data.guest }) : t('review.hello')}</h1>
          <p className="mt-1 text-sand-200/90">{t('review.intro', { property: data.property })}</p>
        </div>
      </header>

      <main className="mx-auto -mt-6 max-w-xl space-y-4 px-4">
        {!result && (
          <section className={`${card} space-y-5`}>
            <div className="flex flex-col items-center gap-2 text-center">
              <h2 className="font-display text-lg font-semibold text-ink">{t('review.question')}</h2>
              <Stars value={rating} onChange={setRating} />
              <p className="h-5 text-sm font-medium text-brand-600">{rating ? t(`review.label_${rating}`) : ''}</p>
            </div>

            {rating > 0 && (
              <>
                <div className="space-y-2 border-t border-sand-200 pt-4">
                  <p className="text-sm text-stone-500">{t('review.detailsHelp')}</p>
                  {REVIEW_DETAILS.map((k) => (
                    <div key={k} className="flex items-center justify-between gap-3">
                      <span className="text-[15px] text-ink">{t(`review.detail_${k}`)}</span>
                      <Stars size="sm" value={details[k] ?? 0} onChange={(n) => setDetails((d) => ({ ...d, [k]: n }))} />
                    </div>
                  ))}
                </div>
                <div>
                  <label className="label">{rating < data.threshold ? t('review.commentLow') : t('review.comment')}</label>
                  <textarea className="input min-h-28" maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('review.commentPlaceholder')} />
                </div>
                {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
                <button className="btn-primary w-full py-3 text-base" disabled={sending} onClick={submit}>
                  {sending ? '…' : t('review.send')}
                </button>
              </>
            )}
          </section>
        )}

        {result === 'positive' && (
          <section className={`${card} space-y-4 text-center`}>
            <div className="text-4xl">🙏</div>
            <h2 className="font-display text-xl font-semibold text-ink">{t('review.thanksPositive')}</h2>
            {platforms.length > 0 ? (
              <>
                <p className="text-[15px] text-ink-soft">{t('review.sharePublic')}</p>
                <div className="space-y-2">
                  {platforms.map((p) => (
                    <button
                      key={p}
                      onClick={() => openPlatform(p)}
                      className="w-full rounded-xl px-4 py-3 text-[15px] font-semibold text-white shadow-sm transition hover:opacity-90"
                      style={{ background: PLATFORM_COLOR[p] }}
                    >
                      {t('review.leaveOn', { platform: PLATFORM_LABEL[p] })}
                    </button>
                  ))}
                </div>
                {comment && <p className="text-xs text-stone-500">{t('review.copyHint')}</p>}
              </>
            ) : (
              <p className="text-[15px] text-ink-soft">{t('review.seeYou')}</p>
            )}
            <button className="text-sm text-stone-500 underline" onClick={() => setResult(null)}>
              {t('review.edit')}
            </button>
          </section>
        )}

        {result === 'negative' && (
          <section className={`${card} space-y-4 text-center`}>
            <div className="text-4xl">🤝</div>
            <h2 className="font-display text-xl font-semibold text-ink">{t('review.thanksNegative')}</h2>
            <p className="text-[15px] text-ink-soft">{t('review.weWillContact')}</p>
            {wa && (
              <a className="btn-primary w-full bg-[#25D366] py-3 hover:bg-[#1ebe5a]" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer">
                💬 {t('review.writeUs')}
              </a>
            )}
            <button className="text-sm text-stone-500 underline" onClick={() => setResult(null)}>
              {t('review.edit')}
            </button>
            {/* Les plateformes interdisent de ne solliciter que les avis positifs : les liens restent accessibles à tous */}
            {platforms.length > 0 && (
              <p className="border-t border-sand-200 pt-3 text-xs text-stone-500">
                {t('review.alsoPublic')}{' '}
                {platforms.map((p, i) => (
                  <span key={p}>
                    {i > 0 && ' · '}
                    <button className="underline" onClick={() => openPlatform(p)}>
                      {PLATFORM_LABEL[p]}
                    </button>
                  </span>
                ))}
              </p>
            )}
          </section>
        )}

        <p className="pt-2 text-center text-xs text-stone-400">
          {data.property} · RiadDesk
        </p>
      </main>
    </div>
  )
}
