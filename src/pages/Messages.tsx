import { format } from 'date-fns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { guidebookUrl } from '../lib/guidebook'
import { fillTemplate, whatsappLink } from '../lib/messages'
import { reviewUrl } from '../lib/reviews'
import { supabase } from '../lib/supabase'
import { LANGS, TEMPLATE_KINDS, type Lang, type MessageTemplate, type Reservation, type TemplateKind } from '../lib/types'

export function Messages() {
  const { t } = useTranslation()
  const { property, rooms } = useApp()
  const [params, setParams] = useSearchParams()
  const [templates, setTemplates] = useState<MessageTemplate[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [kind, setKind] = useState<TemplateKind>('confirmation')
  const [lang, setLang] = useState<Lang>(property?.default_language ?? 'fr')
  const [draft, setDraft] = useState('')
  const [saved, setSaved] = useState(false)
  const [guideToken, setGuideToken] = useState<string | null>(null)
  const [reviewToken, setReviewToken] = useState<string | null>(null)
  const reservationId = params.get('reservation') ?? ''

  const load = useCallback(async () => {
    if (!property) return
    // séjours en cours et à venir, plus les départs des 30 derniers jours (demande d'avis)
    const since = format(new Date(Date.now() - 30 * 86400000), 'yyyy-MM-dd')
    const [tpl, res] = await Promise.all([
      supabase.from('message_templates').select('*').eq('property_id', property.id),
      supabase
        .from('reservations')
        .select('*')
        .eq('property_id', property.id)
        .in('status', ['confirmed', 'pending'])
        .gte('check_out', since)
        .order('check_in')
        .limit(100),
    ])
    setTemplates(tpl.data ?? [])
    const g = await supabase.from('guidebooks').select('token, published').eq('property_id', property.id).maybeSingle()
    setGuideToken(g.data?.published ? g.data.token : null)
    let rv = (await supabase.from('review_settings').select('token').eq('property_id', property.id).maybeSingle()).data
    if (!rv) {
      await supabase.from('review_settings').upsert({ property_id: property.id }, { onConflict: 'property_id', ignoreDuplicates: true })
      rv = (await supabase.from('review_settings').select('token').eq('property_id', property.id).maybeSingle()).data
    }
    setReviewToken(rv?.token ?? null)
    setReservations(res.data ?? [])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  const reservation = reservations.find((r) => r.id === reservationId)

  // Quand on choisit une réservation, on passe dans la langue du voyageur
  useEffect(() => {
    if (reservation) setLang(reservation.language)
  }, [reservation?.id])

  const template = templates.find((x) => x.kind === kind && x.language === lang)
  useEffect(() => {
    setDraft(template?.body ?? '')
  }, [template?.id, template?.body])

  const preview = useMemo(() => {
    if (!reservation || !property) return draft
    const guidebook = guideToken ? guidebookUrl(guideToken, { name: reservation.guest_name, lang: reservation.language, reservation: reservation.id }) : undefined
    const review = reviewToken ? reviewUrl(reviewToken, reservation.id, { lang: reservation.language }) : undefined
    return fillTemplate(draft, reservation, property, rooms.find((r) => r.id === reservation.room_id), { guidebook, review })
  }, [draft, reservation, property, rooms, guideToken, reviewToken])

  async function save() {
    if (!property) return
    const { error } = await supabase
      .from('message_templates')
      .upsert({ property_id: property.id, kind, language: lang, body: draft }, { onConflict: 'property_id,kind,language' })
    if (error) return alert(error.message)
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
    load()
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t('messages.title')}</h1>

      <div className="flex flex-wrap gap-2">
        {TEMPLATE_KINDS.map((k) => (
          <button key={k} className={kind === k ? 'btn-primary' : 'btn-ghost'} onClick={() => setKind(k)}>
            {t(`kind.${k}`)}
          </button>
        ))}
        <select className="input ms-auto w-36" value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
          {LANGS.map((l) => (
            <option key={l} value={l}>
              {t(`lang.${l}`)}
            </option>
          ))}
        </select>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card space-y-3">
          <textarea
            className="input min-h-72"
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="text-xs text-stone-500" dir="ltr">
            {t('messages.variables')}
          </p>
          <button className="btn-primary" onClick={save}>
            {saved ? '✓' : t('common.save')}
          </button>
        </div>

        <div className="card space-y-3">
          <label className="label">{t('messages.pickReservation')}</label>
          <select
            className="input"
            value={reservationId}
            onChange={(e) => setParams(e.target.value ? { reservation: e.target.value } : {})}
          >
            <option value="">—</option>
            {reservations.map((r) => (
              <option key={r.id} value={r.id}>
                {format(new Date(r.check_in), 'dd/MM')} · {r.guest_name || '—'} · {rooms.find((x) => x.id === r.room_id)?.name}
              </option>
            ))}
          </select>
          <div className="label">{t('messages.preview')}</div>
          <div
            className="min-h-32 whitespace-pre-wrap rounded-lg bg-[#e7ffdb] p-3 text-sm [overflow-wrap:anywhere]"
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
          >
            {preview}
          </div>
          {reservation && (
            <a
              className={`btn-primary w-full bg-[#25D366] hover:bg-[#1ebe5a] ${reservation.guest_phone ? '' : 'pointer-events-none opacity-50'}`}
              href={whatsappLink(reservation.guest_phone, preview)}
              target="_blank"
              rel="noreferrer"
            >
              {t('messages.send')}
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
