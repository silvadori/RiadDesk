import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { dateLocale, mad, todayIso } from '../lib/dates'
import { confirmDialog } from '../lib/dialog'
import { pick } from '../lib/guidebook'
import { whatsappLink } from '../lib/messages'
import { DEFAULT_SERVICES, money, SERVICE_ICON, SERVICE_KINDS, type RequestStatus, type Service, type ServiceRequest } from '../lib/services'
import { supabase } from '../lib/supabase'
import { LANGS, type Lang, type Reservation } from '../lib/types'

type Tab = 'requests' | 'catalog'
const STATUS_STYLE: Record<RequestStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 ring-amber-200',
  confirmed: 'bg-zellige-50 text-zellige-700 ring-zellige-500/30',
  declined: 'bg-red-50 text-red-700 ring-red-200',
  done: 'bg-sand-100 text-stone-600 ring-sand-200',
}

/** Extras & services : demandes des voyageurs (livret d'accueil) et catalogue */
export function Services() {
  const { t, i18n } = useTranslation()
  const { property, rooms, reloadProperties } = useApp()
  const currency = property?.services_currency ?? 'MAD'
  const rate = Number(property?.eur_rate ?? 10.8)
  const [rateDraft, setRateDraft] = useState<string>('')
  useEffect(() => setRateDraft(String(rate)), [rate])
  /** montant d'une demande converti en dirhams (comptabilité) */
  const toMad = (r: ServiceRequest) => Number(r.total_mad) * ((r.currency ?? 'MAD') === 'EUR' ? rate : 1)
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'catalog' ? 'catalog' : 'requests'
  const [services, setServices] = useState<Service[]>([])
  const [requests, setRequests] = useState<ServiceRequest[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [lang, setLang] = useState<Lang>('fr')
  const [msg, setMsg] = useState<string | null>(null)
  const locale = dateLocale(i18n.language)

  const load = useCallback(async () => {
    if (!property) return
    let { data: sv } = await supabase.from('services').select('*').eq('property_id', property.id).order('position').order('created_at')
    if (sv && sv.length === 0) {
      // premier passage : catalogue de départ (inséré une seule fois côté serveur)
      await supabase.rpc('services_seed', {
        p_property: property.id,
        p_items: currency === 'EUR' ? DEFAULT_SERVICES.map((d) => ({ ...d, price_mad: Math.round(d.price_mad / rate) })) : DEFAULT_SERVICES,
      })
      sv = (await supabase.from('services').select('*').eq('property_id', property.id).order('position')).data
    }
    setServices((sv ?? []) as Service[])
    const { data: rq } = await supabase.from('service_requests').select('*').eq('property_id', property.id).order('created_at', { ascending: false }).limit(200)
    const reqs = (rq ?? []) as ServiceRequest[]
    setRequests(reqs)
    const ids = [...new Set(reqs.map((r) => r.reservation_id).filter(Boolean))] as string[]
    setReservations(ids.length ? (((await supabase.from('reservations').select('*').in('id', ids)).data ?? []) as Reservation[]) : [])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  const flash = (s: string) => {
    setMsg(s)
    setTimeout(() => setMsg(null), 2500)
  }

  /** Confirmer : ajoute le service aux extras de la réservation (facturation) */
  async function confirm(r: ServiceRequest) {
    if (!property) return
    let extraId: string | null = r.extra_id
    if (r.reservation_id && !extraId) {
      const qty = services.find((s) => s.id === r.service_id)?.per_person ? r.persons : 1
      const { data, error } = await supabase
        .from('reservation_extras')
        .insert({
          property_id: property.id,
          reservation_id: r.reservation_id,
          occurred_on: r.wanted_date ?? todayIso(),
          label: r.currency === 'EUR' ? `${r.service_name} (${money(Number(r.total_mad), 'EUR')})` : r.service_name,
          quantity: qty,
          unit_price_mad: Math.round((toMad(r) / qty) * 100) / 100,
          vat_rate: 10,
        })
        .select('id')
        .single()
      if (error) return flash(error.message)
      extraId = data.id
    }
    await supabase.from('service_requests').update({ status: 'confirmed', extra_id: extraId }).eq('id', r.id)
    flash(r.reservation_id ? t('services.confirmedBilled') : t('services.confirmed'))
    load()
  }

  async function setStatus(r: ServiceRequest, status: RequestStatus) {
    if (status === 'declined' && !(await confirmDialog(t('services.declineConfirm', { service: r.service_name, guest: r.guest_name }), { danger: true })))
      return
    await supabase.from('service_requests').update({ status }).eq('id', r.id)
    load()
  }

  async function saveService(s: Service) {
    const { id, ...rest } = s
    const { error } = await supabase.from('services').update(rest).eq('id', id)
    flash(error ? error.message : t('services.saved'))
  }

  async function addService() {
    if (!property) return
    await supabase
      .from('services')
      .insert({ property_id: property.id, kind: 'other', name: { fr: '' }, description: {}, price_mad: 0, per_person: true, position: services.length + 1 })
    load()
  }

  /** Changer la devise du catalogue : les prix existants sont convertis au taux du riad */
  async function changeCurrency(c: 'MAD' | 'EUR') {
    if (!property || c === currency) return
    if (!(await confirmDialog(t('services.currencyConfirm', { to: c === 'EUR' ? '€' : 'MAD', rate })))) return
    const { error } = await supabase.rpc('services_set_currency', { p_property: property.id, p_currency: c, p_rate: rate, p_convert: true })
    if (error) return flash(error.message)
    await reloadProperties()
    flash(t('services.saved'))
    load()
  }
  async function saveRate() {
    const r = Number(rateDraft)
    if (!property || !(r >= 5 && r <= 20)) return setRateDraft(String(rate))
    const { error } = await supabase.rpc('services_set_currency', { p_property: property.id, p_currency: currency, p_rate: r, p_convert: false })
    if (error) return flash(error.message)
    await reloadProperties()
    flash(t('services.saved'))
  }

  async function removeService(s: Service) {
    if (!(await confirmDialog(t('services.deleteConfirm', { name: pick(s.name, 'fr') || '—' }), { danger: true, okLabel: t('common.delete') }))) return
    await supabase.from('services').delete().eq('id', s.id)
    load()
  }

  const editLocal = (id: string, patch: Partial<Service>) => setServices((cur) => cur.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const pending = requests.filter((r) => r.status === 'pending').length
  const confirmedTotal = requests.filter((r) => r.status === 'confirmed' || r.status === 'done').reduce((a, r) => a + toMad(r), 0)

  return (
    <div className="space-y-6">
      <PageHeader title={t('services.title')} subtitle={t('services.subtitle')} />
      {msg && <p className="rounded-xl bg-zellige-50 px-4 py-2.5 text-sm text-zellige-700">{msg}</p>}

      <div className="flex flex-wrap gap-2 border-b border-sand-200">
        {(['requests', 'catalog'] as Tab[]).map((k) => (
          <button
            key={k}
            onClick={() => setParams({ tab: k })}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${tab === k ? 'border-ink text-ink' : 'border-transparent text-stone-500 hover:text-ink'}`}
          >
            {t(`services.tab_${k}`)}
            {k === 'requests' && pending > 0 && <span className="rounded-full bg-brand-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{pending}</span>}
          </button>
        ))}
      </div>

      {tab === 'requests' && (
        <>
          <p className="text-sm text-stone-500">
            {t('services.requestsHelp')} ·{' '}
            <span className="font-semibold text-ink">
              {t('services.sold', { amount: currency === 'EUR' ? money(confirmedTotal / rate, 'EUR') : mad(confirmedTotal) })}
            </span>
          </p>
          {requests.length === 0 ? (
            <p className="card text-center text-sm text-stone-400">{t('services.noRequests')}</p>
          ) : (
            <ul className="space-y-3">
              {requests.map((r) => {
                const sv = services.find((s) => s.id === r.service_id)
                const res = reservations.find((x) => x.id === r.reservation_id)
                const room = res ? rooms.find((x) => x.id === res.room_id)?.name : null
                const phone = r.guest_contact?.replace(/[^\d+]/g, '') || res?.guest_phone || null
                return (
                  <li key={r.id} className={`card flex flex-wrap items-start gap-4 ${r.status === 'pending' ? 'ring-2 ring-amber-200' : ''}`}>
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sand-100 text-2xl">{SERVICE_ICON[sv?.kind ?? 'other']}</span>
                    <div className="min-w-56 flex-1 space-y-1 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-lg font-semibold text-ink">{r.service_name}</span>
                        <span className={`chip ${STATUS_STYLE[r.status]}`}>{t(`services.status_${r.status}`)}</span>
                      </div>
                      <div className="text-ink-soft">
                        <span className="font-medium">{r.guest_name}</span>
                        {room && <span className="text-stone-500"> · {room}</span>} · {t('services.persons', { count: r.persons })}
                      </div>
                      <div className="text-stone-500">
                        📅 {r.wanted_date ? format(parseISO(r.wanted_date), 'EEEE d MMMM', { locale }) : t('services.noDate')}
                        {r.wanted_time && ` · ${r.wanted_time}`}
                      </div>
                      {r.note && <div className="rounded-lg bg-sand-50 px-3 py-1.5 text-ink-soft">« {r.note} »</div>}
                      {!r.reservation_id && <div className="text-xs text-amber-700">{t('services.noReservation')}</div>}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <div className="font-display text-xl font-semibold text-ink">{money(Number(r.total_mad), r.currency ?? 'MAD')}</div>
                      <div className="flex flex-wrap justify-end gap-2">
                        {phone && (
                          <a
                            href={whatsappLink(phone, t('services.waConfirm', { guest: r.guest_name.split(' ')[0], service: r.service_name }))}
                            target="_blank"
                            rel="noreferrer"
                            className="btn border border-[#25D366] px-3 py-1.5 text-xs text-[#128C7E]"
                          >
                            💬 WhatsApp
                          </a>
                        )}
                        {r.status === 'pending' && (
                          <>
                            <button className="btn bg-red-600 px-3 py-1.5 text-xs text-white hover:bg-red-700" onClick={() => setStatus(r, 'declined')}>
                              {t('services.decline')}
                            </button>
                            <button className="btn bg-zellige-500 px-3 py-1.5 text-xs text-white hover:bg-zellige-700" onClick={() => confirm(r)}>
                              {t('services.confirm')}
                            </button>
                          </>
                        )}
                        {r.status === 'confirmed' && (
                          <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => setStatus(r, 'done')}>
                            ✓ {t('services.markDone')}
                          </button>
                        )}
                      </div>
                      {r.extra_id && <div className="text-[11px] text-zellige-700">✓ {t('services.billed')}</div>}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}

      {tab === 'catalog' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-stone-500">{t('guide.textsIn')}</span>
            {LANGS.map((l) => (
              <button
                key={l}
                onClick={() => setLang(l)}
                className={`rounded-lg px-3 py-1.5 text-sm ${lang === l ? 'bg-ink text-sand-100' : 'bg-white text-ink-soft ring-1 ring-sand-200'}`}
              >
                {l.toUpperCase()}
              </button>
            ))}
            <button className="btn-primary ms-auto" onClick={addService}>
              + {t('services.add')}
            </button>
          </div>
          <p className="text-xs text-stone-500">{t('services.catalogHelp')}</p>

          {/* Devise du catalogue (affichée aux voyageurs) */}
          <section className="card flex flex-wrap items-end gap-4">
            <div className="min-w-56 flex-1">
              <div className="font-medium text-ink">{t('services.currencyTitle')}</div>
              <p className="text-xs text-stone-500">{t('services.currencyHelp')}</p>
            </div>
            <div className="segmented">
              {(['EUR', 'MAD'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => changeCurrency(c)}
                  className={`shrink-0 rounded-lg px-4 py-1.5 transition ${currency === c ? 'bg-white font-medium text-ink shadow-sm' : 'text-stone-500 hover:text-ink'}`}
                >
                  {c === 'EUR' ? '€ Euro' : 'MAD Dirham'}
                </button>
              ))}
            </div>
            <label className="text-sm">
              <span className="label">{t('services.rate')}</span>
              <span className="flex items-center gap-2">
                1 € =
                <input
                  className="input w-24"
                  type="number"
                  step="0.01"
                  min={5}
                  max={20}
                  value={rateDraft}
                  onChange={(e) => setRateDraft(e.target.value)}
                  onBlur={() => Number(rateDraft) !== rate && saveRate()}
                />
                MAD
              </span>
            </label>
          </section>
          {services.map((s) => (
            <section key={s.id} className={`card grid gap-3 sm:grid-cols-[160px_1fr_140px] ${s.active ? '' : 'opacity-60'}`}>
              <select className="input" value={s.kind} onChange={(e) => editLocal(s.id, { kind: e.target.value as Service['kind'] })}>
                {SERVICE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {SERVICE_ICON[k]} {t(`services.kind_${k}`)}
                  </option>
                ))}
              </select>
              <input
                className="input font-medium"
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
                placeholder={t('services.name')}
                value={s.name[lang] ?? ''}
                onChange={(e) => editLocal(s.id, { name: { ...s.name, [lang]: e.target.value } })}
              />
              <div className="flex items-center gap-2">
                <input className="input" type="number" min={0} value={s.price_mad} onChange={(e) => editLocal(s.id, { price_mad: Number(e.target.value) })} />
                <span className="text-xs text-stone-500">{currency === 'EUR' ? '€' : 'MAD'}</span>
              </div>
              <textarea
                className="input sm:col-span-2"
                rows={2}
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
                placeholder={t('services.description')}
                value={s.description[lang] ?? ''}
                onChange={(e) => editLocal(s.id, { description: { ...s.description, [lang]: e.target.value } })}
              />
              <div className="space-y-2 text-sm">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={s.per_person} onChange={(e) => editLocal(s.id, { per_person: e.target.checked })} /> {t('services.perPerson')}
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={s.active} onChange={(e) => editLocal(s.id, { active: e.target.checked })} /> {t('services.active')}
                </label>
              </div>
              <div className="flex gap-2 sm:col-span-3">
                <button className="btn bg-zellige-500 px-4 py-1.5 text-sm text-white hover:bg-zellige-700" onClick={() => saveService(s)}>
                  {t('common.save')}
                </button>
                <button className="ms-auto text-sm text-red-600 hover:underline" onClick={() => removeService(s)}>
                  {t('common.delete')}
                </button>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
