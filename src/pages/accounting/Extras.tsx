import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../../lib/AppContext'
import { mad, todayIso } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import type { Extra, Reservation } from '../../lib/types'
import { confirmDialog } from '../../lib/dialog'

export function Extras() {
  const { t } = useTranslation()
  const { property, rooms } = useApp()
  const [rows, setRows] = useState<Extra[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [resId, setResId] = useState('')
  const [label, setLabel] = useState('')
  const [qty, setQty] = useState(1)
  const [price, setPrice] = useState('')
  const [vat, setVat] = useState(10)
  const [day, setDay] = useState(todayIso())
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!property) return
    const [x, r] = await Promise.all([
      supabase.from('reservation_extras').select('*').eq('property_id', property.id).order('occurred_on', { ascending: false }).limit(300),
      supabase.from('reservations').select('*').eq('property_id', property.id).in('status', ['confirmed', 'pending']).order('check_in', { ascending: false }).limit(150),
    ])
    setRows(x.data ?? [])
    setReservations(r.data ?? [])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  const resLabel = (id: string) => {
    const r = reservations.find((x) => x.id === id)
    return r ? `${r.guest_name || '—'} · ${rooms.find((x) => x.id === r.room_id)?.name ?? ''}` : '—'
  }

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!property) return
    const { error } = await supabase.from('reservation_extras').insert({
      property_id: property.id,
      reservation_id: resId,
      occurred_on: day,
      label,
      quantity: qty,
      unit_price_mad: Number(price),
      vat_rate: vat,
    })
    if (error) return setError(error.message)
    setLabel('')
    setPrice('')
    setQty(1)
    setError(null)
    load()
  }

  async function remove(id: string) {
    if (!(await confirmDialog(t('common.confirmDelete'), { danger: true, okLabel: t('common.delete') }))) return
    await supabase.from('reservation_extras').delete().eq('id', id)
    load()
  }

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="card grid gap-3 md:grid-cols-[1.4fr_1.4fr_70px_110px_70px_130px_auto] md:items-end">
        <div>
          <label className="label">{t('acc.reservation')}</label>
          <select className="input" required value={resId} onChange={(e) => setResId(e.target.value)}>
            <option value="">—</option>
            {reservations.map((r) => (
              <option key={r.id} value={r.id}>
                {format(parseISO(r.check_in), 'dd/MM')} · {resLabel(r.id)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">{t('acc.extraLabel')}</label>
          <input className="input" required value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div>
          <label className="label">{t('acc.qty')}</label>
          <input className="input" type="number" min="0.5" step="0.5" value={qty} onChange={(e) => setQty(Number(e.target.value))} />
        </div>
        <div>
          <label className="label">{t('acc.unitTtc')}</label>
          <input className="input" required type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
        <div>
          <label className="label">{t('acc.vat')}</label>
          <input className="input" type="number" min={0} max={100} value={vat} onChange={(e) => setVat(Number(e.target.value))} />
        </div>
        <div>
          <label className="label">{t('acc.date')}</label>
          <input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </div>
        <button className="btn-primary">{t('acc.addExtra')}</button>
        {error && <p className="text-sm text-red-600 md:col-span-7">{error}</p>}
      </form>

      <div className="card p-0">
        {rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-stone-400">{t('acc.noExtras')}</p>
        ) : (
          <ul className="divide-y divide-sand-100">
            {rows.map((x) => (
              <li key={x.id} className="group flex items-center gap-4 px-5 py-3 text-sm">
                <span className="w-14 text-xs text-stone-400">{format(parseISO(x.occurred_on), 'dd/MM')}</span>
                <div className="flex-1">
                  <div className="font-medium">{x.label}</div>
                  <div className="text-xs text-stone-500">
                    {resLabel(x.reservation_id)} · {Number(x.quantity)} × {mad(Number(x.unit_price_mad))} · TVA {Number(x.vat_rate)} %
                  </div>
                </div>
                <span className="font-semibold tabular-nums">{mad(Number(x.quantity) * Number(x.unit_price_mad))}</span>
                <button className="text-stone-300 opacity-0 group-hover:opacity-100 hover:text-red-600" onClick={() => remove(x.id)} aria-label="delete">
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
