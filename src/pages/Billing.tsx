import { format, parseISO } from 'date-fns'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader, Segmented } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { loadPaymentInfo, usePricing } from '../lib/billing'
import { dateLocale, mad } from '../lib/dates'
import { compressImage } from '../lib/image'
import { supabase } from '../lib/supabase'
import type { PaymentInfo } from '../lib/types'
import { confirmDialog } from '../lib/dialog'

type Cycle = 'monthly' | 'yearly'
type Method = 'transfer' | 'cashplus'

export function Billing({ embedded = false }: { embedded?: boolean }) {
  const { t, i18n } = useTranslation()
  const { property, subscription, isPro, reloadSubscription, rooms, trialDaysLeft, trialEnded } = useApp()
  const onTrial = trialDaysLeft != null
  const pricing = usePricing()
  const [cycle, setCycle] = useState<Cycle>((localStorage.getItem('wantedBilling') as Cycle) || 'monthly')
  const [method, setMethod] = useState<Method>('transfer')
  const [payment, setPayment] = useState<PaymentInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    loadPaymentInfo().then(setPayment)
  }, [])

  const pending = subscription?.status === 'pending_payment'
  const locale = dateLocale(i18n.language)

  async function choosePro() {
    if (!property) return
    setBusy(true)
    setMsg(null)
    const { error } = await supabase.rpc('request_pro', { p_property: property.id, p_billing: cycle, p_method: method })
    setBusy(false)
    if (error) return setMsg({ ok: false, text: error.message })
    localStorage.removeItem('wantedBilling')
    reloadSubscription()
  }

  async function cancelRequest() {
    if (!property || !(await confirmDialog(t('billing.cancelConfirm'), { danger: true }))) return
    await supabase.rpc('cancel_pro_request', { p_property: property.id })
    reloadSubscription()
  }

  async function uploadProof(file: File) {
    if (!property) return
    setBusy(true)
    setMsg(null)
    const isPdf = file.type === 'application/pdf'
    const blob = isPdf ? file : await compressImage(file, 2000, 0.85)
    const path = `${property.id}/${Date.now()}.${isPdf ? 'pdf' : 'jpg'}`
    const up = await supabase.storage.from('payment-proofs').upload(path, blob, { contentType: isPdf ? 'application/pdf' : 'image/jpeg' })
    if (up.error) {
      setBusy(false)
      return setMsg({ ok: false, text: up.error.message })
    }
    const { error } = await supabase.rpc('submit_payment_proof', { p_property: property.id, p_path: path })
    setBusy(false)
    if (error) return setMsg({ ok: false, text: error.message })
    setMsg({ ok: true, text: t('billing.proofSent') })
    reloadSubscription()
  }

  const amount = pending ? Number(subscription?.amount_mad ?? 0) : cycle === 'yearly' ? pricing.pro_yearly_mad : pricing.pro_monthly_mad
  const missing = (v?: string) => !v || !v.trim()
  const Row = ({ label, value, mono }: { label: string; value?: string; mono?: boolean }) => (
    <div className="flex flex-wrap justify-between gap-2 py-2 text-sm">
      <span className="text-stone-500">{label}</span>
      <span className={`font-medium ${mono ? 'font-mono' : ''} ${missing(value) ? 'text-amber-700' : ''}`} dir="ltr">
        {missing(value) ? t('billing.toComplete') : value}
      </span>
    </div>
  )

  return (
    <div className="space-y-6">
      {!embedded && <PageHeader title={t('billing.title')} subtitle={property?.name} />}

      {/* Pack actuel */}
      <section className={`flex flex-wrap items-center gap-4 rounded-2xl p-6 ${isPro ? 'bg-ink text-white' : 'card'}`}>
        <div className="flex-1">
          <div className={`text-[13px] font-bold tracking-[0.08em] uppercase ${isPro ? 'text-sand-100' : 'text-ink'}`}>{t('billing.current')}</div>
          <div className="mt-1 font-display text-3xl font-semibold">
            {isPro ? 'Pro' : t('billing.free')}
            {onTrial && <span className="ms-3 rounded-md bg-brand-500 px-2 py-1 align-middle text-xs font-semibold text-white">{t('trial.badge')}</span>}
          </div>
          <div className={`mt-1 text-sm ${isPro ? 'text-stone-300' : 'text-stone-500'}`}>
            {onTrial && subscription?.current_period_end
              ? `${t('trial.daysLeft', { count: trialDaysLeft })} · ${t('billing.until', { date: format(parseISO(subscription.current_period_end), 'd MMMM yyyy', { locale }) })}`
              : trialEnded && !isPro && !pending
                ? t('trial.endedText')
                : isPro && subscription?.current_period_end
              ? t('billing.until', { date: format(parseISO(subscription.current_period_end), 'd MMMM yyyy', { locale }) })
              : pending
                ? t('billing.pendingShort')
                : t('billing.freeLimit', { n: pricing.free_max_rooms, used: rooms.length })}
          </div>
        </div>
        {isPro && <span className="chip bg-brand-500 text-white ring-brand-500">✓ Booking.com · Expedia</span>}
      </section>

      {msg && <p className={`rounded-xl px-4 py-3 text-sm ${msg.ok ? 'bg-zellige-50 text-zellige-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}

      {/* Choix du Pro */}
      {(!isPro || onTrial) && !pending && (
        <section className="card space-y-5">
          <div>
            <h2 className="font-display text-2xl font-semibold">{t('billing.upgradeTitle')}</h2>
            <p className="text-sm text-stone-600">{t('billing.upgradeSub')}</p>
          </div>
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            {(t('billing.proList', { returnObjects: true }) as string[]).map((f) => (
              <li key={f} className="flex gap-2">
                <span className="text-zellige-500">✓</span>
                {f}
              </li>
            ))}
          </ul>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <div className="label">{t('billing.period')}</div>
              <Segmented
                value={cycle}
                onChange={setCycle}
                options={[
                  { value: 'monthly', label: `${t('billing.monthly')} · ${mad(pricing.pro_monthly_mad)}` },
                  { value: 'yearly', label: `${t('billing.yearly')} · ${mad(pricing.pro_yearly_mad)}` },
                ]}
              />
              {cycle === 'yearly' && <p className="mt-1 text-xs text-zellige-700">{t('billing.yearlySave')}</p>}
            </div>
            <div>
              <div className="label">{t('billing.method')}</div>
              <Segmented
                value={method}
                onChange={setMethod}
                options={[
                  { value: 'transfer', label: `🏦 ${t('billing.transfer')}` },
                  { value: 'cashplus', label: `🟠 CashPlus` },
                ]}
              />
            </div>
          </div>
          <button className="btn-brand px-6 py-3" disabled={busy} onClick={choosePro}>
            {t('billing.choose', { amount: mad(amount) })}
          </button>
        </section>
      )}

      {/* Paiement en attente */}
      {pending && subscription && (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <section className="card space-y-4">
            <div>
              <div className="eyebrow">{t('billing.step1')}</div>
              <h2 className="font-display text-2xl font-semibold">
                {subscription.payment_method === 'cashplus' ? t('billing.payCashplus') : t('billing.payTransfer')}
              </h2>
            </div>
            <div className="rounded-xl bg-brand-50 p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-brand-700">{t('billing.amount')}</div>
                  <div className="font-display text-3xl font-semibold">{mad(Number(subscription.amount_mad))}</div>
                  <div className="text-xs text-stone-500">{subscription.billing === 'yearly' ? t('billing.yearly') : t('billing.monthly')}</div>
                </div>
                <div className="text-end">
                  <div className="text-xs text-brand-700">{t('billing.reference')}</div>
                  <button
                    className="font-mono text-xl font-semibold tracking-wider"
                    onClick={async () => {
                      await navigator.clipboard.writeText(subscription.payment_reference ?? '')
                      setCopied(true)
                      setTimeout(() => setCopied(false), 1500)
                    }}
                  >
                    {subscription.payment_reference} {copied ? '✓' : '⧉'}
                  </button>
                  <div className="text-xs text-stone-500">{t('billing.referenceHelp')}</div>
                </div>
              </div>
            </div>
            <div className="divide-y divide-sand-100">
              {subscription.payment_method === 'cashplus' ? (
                <>
                  <Row label={t('billing.beneficiary')} value={payment?.cashplus_name} />
                  <Row label={t('billing.phone')} value={payment?.cashplus_phone} mono />
                </>
              ) : (
                <>
                  <Row label={t('billing.bank')} value={payment?.bank_name} />
                  <Row label={t('billing.holder')} value={payment?.account_holder} />
                  <Row label="RIB" value={payment?.rib} mono />
                  {payment?.swift && <Row label="SWIFT" value={payment.swift} mono />}
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-3 text-xs">
              <button className="text-stone-500 hover:underline" onClick={cancelRequest}>
                {t('billing.cancelRequest')}
              </button>
              {payment?.whatsapp && (
                <a className="text-[#128C7E] hover:underline" href={`https://wa.me/${payment.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(`RiadDesk Pro — ${subscription.payment_reference}`)}`} target="_blank" rel="noreferrer">
                  💬 {t('billing.whatsapp')}
                </a>
              )}
            </div>
          </section>

          <section className="card space-y-4">
            <div>
              <div className="eyebrow">{t('billing.step2')}</div>
              <h2 className="font-display text-2xl font-semibold">{t('billing.sendProof')}</h2>
              <p className="text-sm text-stone-600">{t('billing.sendProofHelp')}</p>
            </div>
            {subscription.proof_uploaded_at ? (
              <div className="rounded-xl bg-zellige-50 p-4 text-sm text-zellige-700">
                ✓ {t('billing.proofReceived', { date: format(new Date(subscription.proof_uploaded_at), 'dd/MM HH:mm') })}
              </div>
            ) : null}
            <label className="btn-primary w-full cursor-pointer py-3">
              📷 {busy ? t('common.loading') : subscription.proof_uploaded_at ? t('billing.replaceProof') : t('billing.uploadProof')}
              <input type="file" accept="image/*,application/pdf" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && uploadProof(e.target.files[0])} />
            </label>
            <ol className="space-y-2 text-sm text-stone-600">
              <li>1. {t('billing.flow1')}</li>
              <li>2. {t('billing.flow2')}</li>
              <li>3. {t('billing.flow3')}</li>
            </ol>
          </section>
        </div>
      )}
    </div>
  )
}
