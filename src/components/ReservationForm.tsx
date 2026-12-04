import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../lib/AppContext'
import { friendlyError } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { LANGS, SOURCES, STATUSES, type Reservation } from '../lib/types'
import { Modal } from './Modal'
import { confirmDialog } from '../lib/dialog'

export type ReservationDraft = Partial<Reservation> & { room_id?: string | null; check_in?: string }

export function ReservationForm({
  initial,
  onClose,
  onSaved,
}: {
  initial: ReservationDraft
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const { property, rooms, categories } = useApp()
  const today = format(new Date(), 'yyyy-MM-dd')
  const checkIn = initial.check_in ?? today
  const [r, setR] = useState<ReservationDraft>({
    room_id: rooms[0]?.id,
    source: 'direct',
    status: 'confirmed',
    guests: 1,
    language: property?.default_language ?? 'fr',
    amount_mad: 0,
    deposit_paid_mad: 0,
    guest_name: '',
    ...initial,
    check_in: checkIn,
    check_out: initial.check_out ?? format(addDays(parseISO(checkIn), 1), 'yyyy-MM-dd'),
  })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const set = <K extends keyof Reservation>(k: K, v: Reservation[K]) => setR((prev) => ({ ...prev, [k]: v }))
  // hébergement : une chambre précise, ou une catégorie en attente d'attribution (valeur « cat:<id> »)
  const stayValue = r.room_id ?? (r.category_id ? `cat:${r.category_id}` : (rooms[0]?.id ?? ''))
  function setStay(v: string) {
    if (v.startsWith('cat:')) setR((prev) => ({ ...prev, room_id: null, category_id: v.slice(4) }))
    else {
      const room = rooms.find((x) => x.id === v)
      // la catégorie d'origine est conservée (historique) ; à défaut, celle de la chambre
      setR((prev) => ({ ...prev, room_id: v, category_id: prev.category_id ?? room?.category_id ?? null }))
    }
  }
  const nights = r.check_in && r.check_out ? differenceInCalendarDays(parseISO(r.check_out), parseISO(r.check_in)) : 0

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!property) return
    setBusy(true)
    setError(null)
    const payload = {
      property_id: property.id,
      room_id: r.room_id ?? null,
      // colonne ajoutée par la migration attribution : ne l'envoyer que si le
      // riad a des catégories (avant la migration, le comportement est inchangé)
      ...(categories.length > 0 ? { category_id: r.category_id ?? null } : {}),
      source: r.source,
      status: r.status,
      guest_name: r.guest_name ?? '',
      guest_phone: r.guest_phone || null,
      guest_email: r.guest_email || null,
      nationality: r.nationality || null,
      id_document: r.id_document || null,
      guests: Number(r.guests) || 1,
      language: r.language,
      check_in: r.check_in,
      check_out: r.check_out,
      amount_mad: Number(r.amount_mad) || 0,
      deposit_paid_mad: Number(r.deposit_paid_mad) || 0,
      notes: r.notes || null,
    }
    const { error } = r.id
      ? await supabase.from('reservations').update(payload).eq('id', r.id)
      : await supabase.from('reservations').insert(payload)
    setBusy(false)
    if (error) return setError(friendlyError(error))
    onSaved()
  }

  async function remove() {
    if (!r.id || !(await confirmDialog(t('common.confirmDelete'), { danger: true, okLabel: t('common.delete') }))) return
    const { error } = await supabase.from('reservations').delete().eq('id', r.id)
    if (error) return setError(friendlyError(error))
    onSaved()
  }

  return (
    <Modal title={t('reservation.title')} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="label">{t('reservation.room')}</label>
          <select className="input" required value={stayValue} onChange={(e) => setStay(e.target.value)}>
            {categories.length > 0 ? (
              <>
                <optgroup label={t('reservation.roomsGroup')}>
                  {rooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t('reservation.categoriesGroup')}>
                  {categories.map((c) => (
                    <option key={c.id} value={`cat:${c.id}`}>
                      {c.name} — {t('assign.toAssign')}
                    </option>
                  ))}
                </optgroup>
              </>
            ) : (
              rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name}
                </option>
              ))
            )}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">{t('reservation.source')}</label>
            <select className="input" value={r.source} onChange={(e) => set('source', e.target.value as Reservation['source'])}>
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {t(`source.${s}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">{t('reservation.status')}</label>
            <select className="input" value={r.status} onChange={(e) => set('status', e.target.value as Reservation['status'])}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="label">{t('reservation.checkIn')}</label>
          <input className="input" type="date" required value={r.check_in} onChange={(e) => set('check_in', e.target.value)} />
        </div>
        <div>
          <label className="label">
            {t('reservation.checkOut')} {nights > 0 && <span className="text-stone-400">· {t('reservation.nights', { count: nights })}</span>}
          </label>
          <input className="input" type="date" required value={r.check_out} min={r.check_in} onChange={(e) => set('check_out', e.target.value)} />
        </div>
        {r.status !== 'blocked' && (
          <>
            <div>
              <label className="label">{t('reservation.guest')}</label>
              <input className="input" value={r.guest_name ?? ''} onChange={(e) => set('guest_name', e.target.value)} />
            </div>
            <div>
              <label className="label">{t('reservation.phone')}</label>
              <input className="input" dir="ltr" value={r.guest_phone ?? ''} onChange={(e) => set('guest_phone', e.target.value)} placeholder="+33 6…" />
            </div>
            <div>
              <label className="label">{t('reservation.email')}</label>
              <input className="input" type="email" dir="ltr" autoComplete="off" value={r.guest_email ?? ''} onChange={(e) => set('guest_email', e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">{t('reservation.guests')}</label>
                <input className="input" type="number" min={1} value={r.guests} onChange={(e) => set('guests', Number(e.target.value))} />
              </div>
              <div>
                <label className="label">{t('reservation.language')}</label>
                <select className="input" value={r.language} onChange={(e) => set('language', e.target.value as Reservation['language'])}>
                  {LANGS.map((l) => (
                    <option key={l} value={l}>
                      {t(`lang.${l}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="label">{t('reservation.nationality')}</label>
              <input className="input" value={r.nationality ?? ''} onChange={(e) => set('nationality', e.target.value)} />
            </div>
            <div>
              <label className="label">{t('reservation.idDocument')}</label>
              <input className="input" value={r.id_document ?? ''} onChange={(e) => set('id_document', e.target.value)} />
            </div>
            <div>
              <label className="label">{t('reservation.amount')}</label>
              <input className="input" type="number" min={0} step="0.01" value={r.amount_mad} onChange={(e) => set('amount_mad', Number(e.target.value))} />
            </div>
            <div>
              <label className="label">{t('reservation.deposit')}</label>
              <input className="input" type="number" min={0} step="0.01" value={r.deposit_paid_mad} onChange={(e) => set('deposit_paid_mad', Number(e.target.value))} />
            </div>
          </>
        )}
        <div className="sm:col-span-2">
          <label className="label">{t('reservation.notes')}</label>
          <textarea className="input" rows={2} value={r.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
        </div>
        {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}
        <div className="flex gap-2 sm:col-span-2">
          <button className="btn-primary" disabled={busy}>
            {t('common.save')}
          </button>
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          {r.id && (
            <button type="button" className="btn ms-auto text-red-600 hover:bg-red-50" onClick={remove}>
              {t('common.delete')}
            </button>
          )}
        </div>
      </form>
    </Modal>
  )
}
