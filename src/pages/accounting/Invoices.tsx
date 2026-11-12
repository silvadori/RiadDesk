import { differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal } from '../../components/Modal'
import { useApp } from '../../lib/AppContext'
import { mad, todayIso } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import { autoSyncZoho } from '../../lib/zoho'
import type { Invoice, InvoiceLine, Property, Reservation } from '../../lib/types'
import { confirmDialog } from '../../lib/dialog'

export function computeTotals(lines: InvoiceLine[], touristTax: number) {
  let ht = 0
  let vat = 0
  for (const l of lines) {
    const ttc = l.quantity * l.unit_ttc
    const lineHt = ttc / (1 + l.vat_rate / 100)
    ht += lineHt
    vat += ttc - lineHt
  }
  return { ht: round(ht), vat: round(vat), ttc: round(ht + vat + touristTax) }
}
const round = (n: number) => Math.round(n * 100) / 100

const STATUS_CHIP = {
  issued: 'bg-amber-50 text-amber-800 ring-amber-200',
  paid: 'bg-zellige-50 text-zellige-700 ring-zellige-50',
  cancelled: 'bg-stone-100 text-stone-500 ring-stone-200',
}

export function Invoices() {
  const { t } = useTranslation()
  const { property } = useApp()
  const [rows, setRows] = useState<Invoice[]>([])
  const [creating, setCreating] = useState(false)
  const [viewing, setViewing] = useState<Invoice | null>(null)
  const [zohoMsg, setZohoMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!property) return
    const { data } = await supabase.from('invoices').select('*').eq('property_id', property.id).order('created_at', { ascending: false })
    setRows(data ?? [])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  // Envoi automatique vers Zoho Books (si connecté) après chaque création / changement de statut
  const pushZoho = useCallback(async () => {
    if (!property) return
    const r = await autoSyncZoho(property.id)
    if (r.synced) setZohoMsg(r.errors ? t('zoho.autoError') : t('zoho.autoOk'))
    load()
  }, [property, load, t])

  async function setStatus(inv: Invoice, status: Invoice['status']) {
    await supabase.from('invoices').update({ status }).eq('id', inv.id)
    load()
    pushZoho()
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        {zohoMsg && <span className="text-xs text-stone-500">{zohoMsg}</span>}
        <button className="btn-primary ms-auto" onClick={() => setCreating(true)}>
          + {t('acc.newInvoice')}
        </button>
      </div>
      <div className="card overflow-x-auto p-0" tabIndex={0} role="region" aria-label={t('acc.invoices')}>
        <table className="w-full text-sm">
          <thead className="bg-sand-50 text-xs text-stone-500">
            <tr>
              {['number', 'date', 'customer', 'totalTtc', 'status'].map((h) => (
                <th key={h} className="px-4 py-2.5 text-start font-medium">
                  {t(`acc.${h}`)}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="p-10 text-center text-stone-400">
                  {t('acc.noInvoices')}
                </td>
              </tr>
            )}
            {rows.map((inv) => (
              <tr key={inv.id} className="border-t border-sand-100">
                <td className="px-4 py-2.5 font-mono text-xs">{inv.number}</td>
                <td className="px-4 py-2.5">{format(parseISO(inv.issued_on), 'dd/MM/yyyy')}</td>
                <td className="px-4 py-2.5 font-medium">{inv.customer_name}</td>
                <td className="px-4 py-2.5 tabular-nums">{mad(Number(inv.total_ttc))}</td>
                <td className="px-4 py-2.5">
                  <span className={`chip ${STATUS_CHIP[inv.status]}`}>{t(`acc.${inv.status}`)}</span>
                  {inv.zoho_invoice_id && <span className="chip ms-1 bg-red-50 text-[#c41f22] ring-red-100">Zoho ✓</span>}
                </td>
                <td className="px-4 py-2.5 text-end whitespace-nowrap">
                  <button className="text-xs text-brand-600 hover:underline" onClick={() => setViewing(inv)}>
                    {t('acc.print')}
                  </button>
                  {inv.status === 'issued' && (
                    <>
                      <button className="ms-3 text-xs text-zellige-700 hover:underline" onClick={() => setStatus(inv, 'paid')}>
                        {t('acc.markPaid')}
                      </button>
                      <button className="ms-3 text-xs text-stone-500 hover:underline" onClick={async () => (await confirmDialog(`${t('acc.cancel')} ${inv.number} ?`, { danger: true })) && setStatus(inv, 'cancelled')}>
                        {t('acc.cancel')}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && (
        <InvoiceEditor
          onClose={() => setCreating(false)}
          onSaved={(inv) => {
            setCreating(false)
            load()
            setViewing(inv)
            pushZoho()
          }}
        />
      )}
      {viewing && property && <InvoiceView invoice={viewing} property={property} onClose={() => setViewing(null)} />}
    </div>
  )
}

function InvoiceEditor({ onClose, onSaved }: { onClose: () => void; onSaved: (inv: Invoice) => void }) {
  const { t } = useTranslation()
  const { property, rooms } = useApp()
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [resId, setResId] = useState('')
  const [customer, setCustomer] = useState('')
  const [address, setAddress] = useState('')
  const [lines, setLines] = useState<InvoiceLine[]>([{ label: '', quantity: 1, unit_ttc: 0, vat_rate: 10 }])
  const [taxRate, setTaxRate] = useState(0)
  const [guestNights, setGuestNights] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!property) return
    supabase
      .from('reservations')
      .select('*')
      .eq('property_id', property.id)
      .in('status', ['confirmed', 'pending'])
      .order('check_in', { ascending: false })
      .limit(100)
      .then(({ data }) => setReservations(data ?? []))
  }, [property])

  async function pickReservation(id: string) {
    setResId(id)
    const r = reservations.find((x) => x.id === id)
    if (!r) return
    const nights = Math.max(1, differenceInCalendarDays(parseISO(r.check_out), parseISO(r.check_in)))
    const room = rooms.find((x) => x.id === r.room_id)?.name ?? ''
    const { data: extras } = await supabase.from('reservation_extras').select('*').eq('reservation_id', id)
    setCustomer(r.guest_name)
    setGuestNights(nights * r.guests)
    setLines([
      {
        label: t('acc.stayLine', { room, from: format(parseISO(r.check_in), 'dd/MM/yyyy'), to: format(parseISO(r.check_out), 'dd/MM/yyyy') }),
        quantity: nights,
        unit_ttc: round(Number(r.amount_mad) / nights),
        vat_rate: 10,
      },
      ...(extras ?? []).map((e) => ({ label: e.label, quantity: Number(e.quantity), unit_ttc: Number(e.unit_price_mad), vat_rate: Number(e.vat_rate) })),
    ])
  }

  const touristTax = round(taxRate * guestNights)
  const totals = useMemo(() => computeTotals(lines, touristTax), [lines, touristTax])
  const setLine = (i: number, patch: Partial<InvoiceLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))

  async function issue() {
    if (!property) return
    if (!customer.trim() || lines.some((l) => !l.label.trim())) return setError(t('acc.customer') + ' ?')
    setBusy(true)
    const { data: number, error: e1 } = await supabase.rpc('next_invoice_number', { p_property: property.id })
    if (e1) {
      setBusy(false)
      return setError(e1.message)
    }
    const { data, error } = await supabase
      .from('invoices')
      .insert({
        property_id: property.id,
        number,
        issued_on: todayIso(),
        reservation_id: resId || null,
        customer_name: customer.trim(),
        customer_address: address || null,
        lines,
        total_ht: totals.ht,
        total_vat: totals.vat,
        tourist_tax: touristTax,
        total_ttc: totals.ttc,
      })
      .select()
      .single()
    setBusy(false)
    if (error) return setError(error.message)
    onSaved(data)
  }

  return (
    <Modal title={t('acc.newInvoice')} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="label">{t('acc.fromReservation')}</label>
          <select className="input" value={resId} onChange={(e) => pickReservation(e.target.value)}>
            <option value="">—</option>
            {reservations.map((r) => (
              <option key={r.id} value={r.id}>
                {format(parseISO(r.check_in), 'dd/MM/yy')} · {r.guest_name || '—'} · {rooms.find((x) => x.id === r.room_id)?.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">{t('acc.customer')}</label>
            <input className="input" value={customer} onChange={(e) => setCustomer(e.target.value)} />
          </div>
          <div>
            <label className="label">{t('acc.customerAddress')}</label>
            <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
        </div>
        <div className="space-y-2">
          <div className="grid grid-cols-[1fr_64px_100px_64px_24px] gap-2 text-xs text-stone-500">
            <span>{t('acc.line')}</span>
            <span>{t('acc.qty')}</span>
            <span>{t('acc.unitTtc')}</span>
            <span>{t('acc.vat')}</span>
          </div>
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_64px_100px_64px_24px] gap-2">
              <input className="input" value={l.label} onChange={(e) => setLine(i, { label: e.target.value })} />
              <input className="input" type="number" min={0} step="0.5" value={l.quantity} onChange={(e) => setLine(i, { quantity: Number(e.target.value) })} />
              <input className="input" type="number" min={0} step="0.01" value={l.unit_ttc} onChange={(e) => setLine(i, { unit_ttc: Number(e.target.value) })} />
              <input className="input" type="number" min={0} max={100} value={l.vat_rate} onChange={(e) => setLine(i, { vat_rate: Number(e.target.value) })} />
              <button className="text-stone-400 hover:text-red-600" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="remove">
                ×
              </button>
            </div>
          ))}
          <button className="text-sm text-brand-600 hover:underline" onClick={() => setLines([...lines, { label: '', quantity: 1, unit_ttc: 0, vat_rate: 10 }])}>
            {t('acc.addLine')}
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">{t('acc.touristTax')}</label>
            <input className="input" type="number" min={0} step="0.5" value={taxRate} onChange={(e) => setTaxRate(Number(e.target.value))} />
            {guestNights > 0 && <p className="mt-1 text-xs text-stone-500">× {guestNights} = {mad(touristTax)}</p>}
          </div>
          <dl className="space-y-1 rounded-xl bg-sand-50 p-3 text-sm">
            <div className="flex justify-between">
              <dt>{t('acc.totalHt')}</dt>
              <dd className="tabular-nums">{mad(totals.ht)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>{t('acc.totalVat')}</dt>
              <dd className="tabular-nums">{mad(totals.vat)}</dd>
            </div>
            <div className="flex justify-between font-semibold">
              <dt>{t('acc.totalTtc')}</dt>
              <dd className="tabular-nums">{mad(totals.ttc)}</dd>
            </div>
          </dl>
        </div>
        <p className="text-xs text-stone-400">{t('acc.vatNote')}</p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary" disabled={busy} onClick={issue}>
          {t('acc.issue')}
        </button>
      </div>
    </Modal>
  )
}

export function InvoiceView({ invoice, property, onClose }: { invoice: Invoice; property: Property; onClose: () => void }) {
  const { t } = useTranslation()
  const money = (n: number) => `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`
  return (
    <Modal title={`${t('acc.invoices')} ${invoice.number}`} onClose={onClose}>
      <div className="print-area space-y-6 text-sm" dir="ltr">
        <div className="flex justify-between gap-6">
          <div>
            <div className="font-display text-2xl font-semibold">{property.legal_name || property.name}</div>
            <div className="text-stone-600">{property.address || property.city}</div>
            <div className="mt-1 text-xs text-stone-500">
              {property.ice && <>ICE {property.ice} · </>}
              {property.if_number && <>IF {property.if_number} · </>}
              {property.rc && <>RC {property.rc} · </>}
              {property.patente && <>Patente {property.patente}</>}
            </div>
          </div>
          <div className="text-end">
            <div className="eyebrow">Facture</div>
            <div className="font-mono text-lg">{invoice.number}</div>
            <div className="text-stone-500">{format(parseISO(invoice.issued_on), 'dd/MM/yyyy')}</div>
            {invoice.status === 'cancelled' && <div className="mt-1 font-semibold text-red-600">ANNULÉE</div>}
          </div>
        </div>
        <div className="rounded-xl bg-sand-50 p-3">
          <div className="eyebrow">{t('acc.customer')}</div>
          <div className="font-medium">{invoice.customer_name}</div>
          {invoice.customer_address && <div className="text-stone-600">{invoice.customer_address}</div>}
        </div>
        <table className="w-full">
          <thead className="border-b border-sand-200 text-xs text-stone-500">
            <tr>
              <th className="py-2 text-start font-medium">{t('acc.line')}</th>
              <th className="py-2 text-end font-medium">{t('acc.qty')}</th>
              <th className="py-2 text-end font-medium">{t('acc.unitTtc')}</th>
              <th className="py-2 text-end font-medium">{t('acc.vat')}</th>
              <th className="py-2 text-end font-medium">TTC</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((l, i) => (
              <tr key={i} className="border-b border-sand-100">
                <td className="py-2">{l.label}</td>
                <td className="py-2 text-end tabular-nums">{l.quantity}</td>
                <td className="py-2 text-end tabular-nums">{money(l.unit_ttc)}</td>
                <td className="py-2 text-end tabular-nums">{l.vat_rate} %</td>
                <td className="py-2 text-end tabular-nums">{money(l.quantity * l.unit_ttc)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="ms-auto w-72 space-y-1">
          <div className="flex justify-between">
            <dt>{t('acc.totalHt')}</dt>
            <dd className="tabular-nums">{money(Number(invoice.total_ht))}</dd>
          </div>
          <div className="flex justify-between">
            <dt>{t('acc.totalVat')}</dt>
            <dd className="tabular-nums">{money(Number(invoice.total_vat))}</dd>
          </div>
          {Number(invoice.tourist_tax) > 0 && (
            <div className="flex justify-between">
              <dt>Taxe de séjour</dt>
              <dd className="tabular-nums">{money(Number(invoice.tourist_tax))}</dd>
            </div>
          )}
          <div className="flex justify-between border-t border-sand-200 pt-1 text-base font-semibold">
            <dt>{t('acc.totalTtc')}</dt>
            <dd className="tabular-nums">{money(Number(invoice.total_ttc))}</dd>
          </div>
        </dl>
      </div>
      <button className="btn-primary no-print mt-6" onClick={() => window.print()}>
        {t('acc.print')}
      </button>
    </Modal>
  )
}
