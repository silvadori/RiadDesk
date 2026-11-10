import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { dateLocale } from '../lib/dates'
import { promptDialog } from '../lib/dialog'
import { whatsappLink } from '../lib/messages'
import { PLATFORM_LABEL, REVIEW_DETAILS, REVIEW_PLATFORMS, reviewUrl, type Review, type ReviewPlatform, type ReviewSettings } from '../lib/reviews'
import { supabase } from '../lib/supabase'
import type { Reservation } from '../lib/types'

type Filter = 'all' | 'todo' | 'positive'

const starsText = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n)

/** Avis clients : notes reçues après séjour, avis à traiter, liens des plateformes */
export function Reviews() {
  const { t, i18n } = useTranslation()
  const { property, rooms } = useApp()
  const [params, setParams] = useSearchParams()
  const filter = (params.get('f') as Filter) || 'all'
  const [reviews, setReviews] = useState<Review[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [settings, setSettings] = useState<ReviewSettings | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const locale = dateLocale(i18n.language)

  const load = useCallback(async () => {
    if (!property) return
    let { data: st } = await supabase.from('review_settings').select('*').eq('property_id', property.id).maybeSingle()
    if (!st) {
      // premier passage : crée le lien secret du riad
      await supabase.from('review_settings').upsert({ property_id: property.id }, { onConflict: 'property_id', ignoreDuplicates: true })
      st = (await supabase.from('review_settings').select('*').eq('property_id', property.id).maybeSingle()).data
    }
    setSettings(st as ReviewSettings | null)
    const { data: rv } = await supabase.from('reviews').select('*').eq('property_id', property.id).order('created_at', { ascending: false }).limit(500)
    const list = (rv ?? []) as Review[]
    setReviews(list)
    const ids = [...new Set(list.map((r) => r.reservation_id).filter(Boolean))] as string[]
    setReservations(ids.length ? (((await supabase.from('reservations').select('*').in('id', ids)).data ?? []) as Reservation[]) : [])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  const flash = (s: string) => {
    setMsg(s)
    setTimeout(() => setMsg(null), 2500)
  }

  const threshold = settings?.threshold ?? 4
  const stats = useMemo(() => {
    const n = reviews.length
    const avg = n ? reviews.reduce((a, r) => a + r.rating, 0) / n : 0
    const dist = [5, 4, 3, 2, 1].map((s) => ({ s, c: reviews.filter((r) => r.rating === s).length }))
    const happy = reviews.filter((r) => r.rating >= threshold)
    const shared = happy.filter((r) => r.public_platform).length
    const detail = REVIEW_DETAILS.map((k) => {
      const vals = reviews.map((r) => r.details?.[k]).filter((v): v is number => typeof v === 'number')
      return { k, avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null }
    })
    return { n, avg, dist, happy: happy.length, shared, detail, todo: reviews.filter((r) => r.rating < threshold && r.status === 'new').length }
  }, [reviews, threshold])

  const shown = reviews.filter((r) => (filter === 'todo' ? r.rating < threshold && r.status === 'new' : filter === 'positive' ? r.rating >= threshold : true))

  async function markHandled(r: Review) {
    const note = await promptDialog(t('reviews.handledPrompt'), r.handled_note ?? '', { okLabel: t('reviews.markHandled') })
    if (note === null) return
    await supabase.from('reviews').update({ status: 'handled', handled_note: note.trim() || null }).eq('id', r.id)
    load()
  }

  async function saveSettings() {
    if (!settings) return
    const clean = (s: string | null) => {
      const v = (s ?? '').trim()
      return v ? (/^https?:\/\//.test(v) ? v.replace(/^http:/, 'https:') : `https://${v}`) : null
    }
    const { error } = await supabase
      .from('review_settings')
      .update({
        google_url: clean(settings.google_url),
        booking_url: clean(settings.booking_url),
        tripadvisor_url: clean(settings.tripadvisor_url),
        airbnb_url: clean(settings.airbnb_url),
        threshold: settings.threshold,
        updated_at: new Date().toISOString(),
      })
      .eq('property_id', settings.property_id)
    flash(error ? error.message : t('reviews.saved'))
    if (!error) load()
  }

  const linkCount = settings ? REVIEW_PLATFORMS.filter((p) => settings[`${p}_url`]).length : 0

  return (
    <div className="space-y-6">
      <PageHeader title={t('reviews.title')} subtitle={t('reviews.subtitle')} />
      {msg && <p className="rounded-xl bg-zellige-50 px-4 py-2.5 text-sm text-zellige-700">{msg}</p>}

      {/* Chiffres clés */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card flex items-center gap-5">
          <div>
            <div className="font-display text-5xl font-semibold text-ink">{stats.n ? stats.avg.toFixed(1) : '—'}</div>
            <div className="text-lg tracking-wider text-ochre-500" dir="ltr">
              {starsText(Math.round(stats.avg))}
            </div>
            <div className="text-sm text-stone-500">{t('reviews.count', { count: stats.n })}</div>
          </div>
          <div className="flex-1 space-y-1">
            {stats.dist.map(({ s, c }) => (
              <div key={s} className="flex items-center gap-2 text-xs text-stone-500" dir="ltr">
                <span className="w-3">{s}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-sand-100">
                  <div className={`h-full rounded-full ${s >= threshold ? 'bg-zellige-500' : s === 3 ? 'bg-ochre-500' : 'bg-brand-500'}`} style={{ width: `${stats.n ? (c / stats.n) * 100 : 0}%` }} />
                </div>
                <span className="w-5 text-end">{c}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card space-y-2">
          <div className="eyebrow">{t('reviews.details')}</div>
          {stats.detail.map(({ k, avg }) => (
            <div key={k} className="flex items-center justify-between text-sm">
              <span className="text-ink-soft">{t(`review.detail_${k}`)}</span>
              <span className="font-semibold text-ink">{avg == null ? '—' : `${avg.toFixed(1)} / 5`}</span>
            </div>
          ))}
        </div>
        <div className="card space-y-3">
          <div className="eyebrow">{t('reviews.funnel')}</div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink-soft">{t('reviews.happy', { threshold })}</span>
            <span className="font-display text-2xl font-semibold text-zellige-700">{stats.happy}</span>
          </div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink-soft">{t('reviews.shared')}</span>
            <span className="font-display text-2xl font-semibold text-ink">{stats.shared}</span>
          </div>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink-soft">{t('reviews.todo')}</span>
            <span className={`font-display text-2xl font-semibold ${stats.todo ? 'text-brand-600' : 'text-stone-400'}`}>{stats.todo}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        {/* Liste des avis */}
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 border-b border-sand-200">
            {(['all', 'todo', 'positive'] as Filter[]).map((k) => (
              <button
                key={k}
                onClick={() => setParams(k === 'all' ? {} : { f: k })}
                className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${filter === k ? 'border-ink text-ink' : 'border-transparent text-stone-500 hover:text-ink'}`}
              >
                {t(`reviews.filter_${k}`)}
                {k === 'todo' && stats.todo > 0 && <span className="rounded-full bg-brand-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{stats.todo}</span>}
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <p className="card text-center text-sm text-stone-400">{reviews.length ? t('reviews.noneFiltered') : t('reviews.none')}</p>
          ) : (
            <ul className="space-y-3">
              {shown.map((r) => {
                const res = reservations.find((x) => x.id === r.reservation_id)
                const room = res ? rooms.find((x) => x.id === res.room_id)?.name : null
                const low = r.rating < threshold
                return (
                  <li key={r.id} className={`card space-y-2 ${low && r.status === 'new' ? 'ring-2 ring-brand-100' : ''}`}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className={`text-xl tracking-wider ${low ? 'text-brand-500' : 'text-ochre-500'}`} dir="ltr">
                        {starsText(r.rating)}
                      </span>
                      <span className="font-display text-lg font-semibold text-ink">{r.guest_name}</span>
                      {low && <span className={`chip ${r.status === 'new' ? 'bg-brand-50 text-brand-700 ring-brand-100' : 'bg-sand-100 text-stone-600 ring-sand-200'}`}>{t(`reviews.status_${r.status}`)}</span>}
                      {r.public_platform && (
                        <span className="chip bg-zellige-50 text-zellige-700 ring-zellige-500/30">↗ {PLATFORM_LABEL[r.public_platform as ReviewPlatform]}</span>
                      )}
                      <span className="ms-auto text-xs text-stone-500">{format(parseISO(r.created_at), 'd MMM yyyy', { locale })}</span>
                    </div>
                    <div className="text-sm text-stone-500">
                      {room && `${room} · `}
                      {res && `${format(parseISO(res.check_in), 'd MMM', { locale })} → ${format(parseISO(res.check_out), 'd MMM', { locale })}`}
                      {res && ` · ${t(`source.${res.source}`)}`}
                    </div>
                    {Object.keys(r.details ?? {}).length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {REVIEW_DETAILS.filter((k) => r.details[k]).map((k) => (
                          <span key={k} className="rounded-lg bg-sand-50 px-2 py-0.5 text-xs text-ink-soft">
                            {t(`review.detail_${k}`)} {r.details[k]}/5
                          </span>
                        ))}
                      </div>
                    )}
                    {r.comment && <p className="rounded-lg bg-sand-50 px-3 py-2 text-[15px] whitespace-pre-line text-ink-soft">« {r.comment} »</p>}
                    {r.handled_note && <p className="text-sm text-zellige-700">✓ {r.handled_note}</p>}
                    {low && (
                      <div className="flex flex-wrap justify-end gap-2 pt-1">
                        {res?.guest_phone && (
                          <a
                            href={whatsappLink(res.guest_phone, t('reviews.waSorry', { guest: r.guest_name.split(' ')[0], property: property?.name }))}
                            target="_blank"
                            rel="noreferrer"
                            className="btn border border-[#25D366] px-3 py-1.5 text-xs text-[#128C7E]"
                          >
                            💬 {t('reviews.contact')}
                          </a>
                        )}
                        <button className="btn bg-zellige-500 px-3 py-1.5 text-xs text-white hover:bg-zellige-700" onClick={() => markHandled(r)}>
                          ✓ {r.status === 'new' ? t('reviews.markHandled') : t('reviews.editNote')}
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* Réglages */}
        <aside className="space-y-4">
          <div className="card space-y-3">
            <h2 className="section-title">{t('reviews.howTitle')}</h2>
            <ol className="list-decimal space-y-1.5 ps-5 text-sm text-ink-soft">
              <li>{t('reviews.how1')}</li>
              <li>{t('reviews.how2', { threshold })}</li>
              <li>{t('reviews.how3')}</li>
            </ol>
            {linkCount === 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t('reviews.noLinks')}</p>}
          </div>

          {settings && (
            <div className="card space-y-3">
              <h2 className="section-title">{t('reviews.settings')}</h2>
              {REVIEW_PLATFORMS.map((p) => (
                <div key={p}>
                  <label className="label">{t('reviews.linkLabel', { platform: PLATFORM_LABEL[p] })}</label>
                  <input
                    className="input"
                    dir="ltr"
                    placeholder="https://…"
                    value={settings[`${p}_url`] ?? ''}
                    onChange={(e) => setSettings({ ...settings, [`${p}_url`]: e.target.value })}
                  />
                </div>
              ))}
              <p className="text-xs text-stone-500">{t('reviews.linksHelp')}</p>
              <div>
                <label className="label">{t('reviews.threshold')}</label>
                <select className="input" value={settings.threshold} onChange={(e) => setSettings({ ...settings, threshold: Number(e.target.value) })}>
                  {[5, 4, 3].map((n) => (
                    <option key={n} value={n}>
                      {t('reviews.thresholdOption', { n })}
                    </option>
                  ))}
                </select>
              </div>
              <button className="btn-primary w-full" onClick={saveSettings}>
                {t('common.save')}
              </button>
              {reservations[0] && (
                <a className="block text-center text-xs text-stone-500 underline" href={reviewUrl(settings.token, reservations[0].id)} target="_blank" rel="noreferrer">
                  {t('reviews.preview')}
                </a>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
