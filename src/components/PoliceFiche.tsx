import { format, parseISO } from 'date-fns'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import type { IdDocumentType, Reservation, ReservationGuest } from '../lib/types'
import { Dialog } from './Modal'

type GuestDraft = Omit<ReservationGuest, 'id' | 'reservation_id' | 'property_id'> & { id?: string }

const emptyGuest = (position: number): GuestDraft => ({
  first_name: '',
  last_name: '',
  birth_date: null,
  birth_place: null,
  nationality: null,
  profession: null,
  home_address: null,
  id_type: 'passport',
  id_number: null,
  id_issued_date: null,
  id_issued_place: null,
  is_main: position === 0,
  position,
})

/** Pré-remplit le premier voyageur depuis les champs de la réservation. */
function fromReservation(r: Reservation): GuestDraft {
  const parts = (r.guest_name || '').trim().split(/\s+/)
  const first = parts.length > 1 ? parts.slice(0, -1).join(' ') : (parts[0] ?? '')
  const last = parts.length > 1 ? (parts[parts.length - 1] ?? '') : ''
  return {
    ...emptyGuest(0),
    first_name: first,
    last_name: last,
    nationality: r.nationality,
    id_number: r.id_document,
    id_type: (r.nationality ?? '').toLowerCase().includes('maroc') ? 'cin' : 'passport',
  }
}

const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const fmtDate = (d: string | null) => (d ? format(parseISO(d), 'dd/MM/yyyy') : '')

/** Construit le HTML imprimable : une fiche d'hébergement par voyageur, format officiel. */
function buildPrintHtml(
  guests: GuestDraft[],
  reservation: Reservation,
  propertyName: string,
  propertyAddress: string,
  roomName: string,
  labels: Record<string, string>,
): string {
  const fiches = guests
    .map(
      (g) => `
  <section class="fiche">
    <header>
      <div class="state">Royaume du Maroc</div>
      <div class="state-sub">Ministère de l'Intérieur — Direction Générale de la Sûreté Nationale</div>
      <h1>Fiche d'hébergement</h1>
      <div class="hotel">${esc(propertyName)}${propertyAddress ? ` — ${esc(propertyAddress)}` : ''}</div>
    </header>
    <table>
      <tr><td class="k">${labels.lastName}</td><td class="v">${esc(g.last_name)}</td>
          <td class="k">${labels.firstName}</td><td class="v">${esc(g.first_name)}</td></tr>
      <tr><td class="k">${labels.birthDate}</td><td class="v">${fmtDate(g.birth_date)}</td>
          <td class="k">${labels.birthPlace}</td><td class="v">${esc(g.birth_place)}</td></tr>
      <tr><td class="k">${labels.nationality}</td><td class="v">${esc(g.nationality)}</td>
          <td class="k">${labels.profession}</td><td class="v">${esc(g.profession)}</td></tr>
      <tr><td class="k">${labels.homeAddress}</td><td class="v" colspan="3">${esc(g.home_address)}</td></tr>
      <tr><td class="k">${labels.idType}</td><td class="v">${esc(labels[`id_${g.id_type}`])}</td>
          <td class="k">${labels.idNumber}</td><td class="v">${esc(g.id_number)}</td></tr>
      <tr><td class="k">${labels.idIssuedDate}</td><td class="v">${fmtDate(g.id_issued_date)}</td>
          <td class="k">${labels.idIssuedPlace}</td><td class="v">${esc(g.id_issued_place)}</td></tr>
      <tr><td class="k">${labels.room}</td><td class="v">${esc(roomName)}</td>
          <td class="k">${labels.guestsCount}</td><td class="v">${reservation.guests}</td></tr>
      <tr><td class="k">${labels.arrival}</td><td class="v">${fmtDate(reservation.check_in)}</td>
          <td class="k">${labels.departure}</td><td class="v">${fmtDate(reservation.check_out)}</td></tr>
    </table>
    <footer>
      <div class="sign">${labels.signature}<span class="line"></span></div>
      <div class="sign">${labels.hotelStamp}<span class="line"></span></div>
    </footer>
  </section>`,
    )
    .join('')

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<title>${labels.title} — ${esc(propertyName)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #111; margin: 0; }
  .fiche { page-break-after: always; border: 1.5px solid #111; padding: 18px 22px; }
  .fiche:last-child { page-break-after: auto; }
  header { text-align: center; border-bottom: 1px solid #111; padding-bottom: 10px; margin-bottom: 14px; }
  .state { font-size: 15px; font-weight: bold; letter-spacing: .04em; }
  .state-sub { font-size: 11px; color: #444; margin-top: 2px; }
  h1 { font-size: 20px; margin: 10px 0 4px; text-transform: uppercase; letter-spacing: .08em; }
  .hotel { font-size: 12px; color: #333; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td { border: 1px solid #999; padding: 7px 9px; vertical-align: top; }
  td.k { width: 17%; background: #f3f3f3; font-weight: bold; font-size: 11.5px; }
  td.v { width: 33%; min-height: 18px; }
  footer { display: flex; justify-content: space-between; margin-top: 42px; font-size: 12px; }
  .sign .line { display: block; width: 180px; border-bottom: 1px solid #111; margin-top: 36px; }
</style></head><body>${fiches}
<script>window.onload = () => window.print()</script></body></html>`
}

export function PoliceFiche({
  reservation,
  onClose,
}: {
  reservation: Reservation
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { property, rooms } = useApp()
  const [guests, setGuests] = useState<GuestDraft[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const roomName = rooms.find((r) => r.id === reservation.room_id)?.name ?? '—'
  const propertyAddress = [property?.address, property?.city].filter(Boolean).join(', ')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data, error } = await supabase
        .from('reservation_guests')
        .select('*')
        .eq('reservation_id', reservation.id)
        .order('position')
      if (cancelled) return
      if (error) setError(error.message)
      setGuests(data && data.length ? (data as ReservationGuest[]) : [fromReservation(reservation)])
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [reservation])

  const set = (i: number, field: keyof GuestDraft, value: string | boolean | null) =>
    setGuests((gs) => gs.map((g, j) => (j === i ? { ...g, [field]: value } : g)))

  const addGuest = () =>
    setGuests((gs) => [...gs, { ...emptyGuest(gs.length), nationality: gs[0]?.nationality ?? null }])

  const removeGuest = (i: number) =>
    setGuests((gs) => gs.filter((_, j) => j !== i).map((g, j) => ({ ...g, position: j, is_main: j === 0 })))

  const save = async (): Promise<boolean> => {
    if (!property) return false
    setSaving(true)
    setError(null)
    const rows = guests.map((g, i) => ({
      reservation_id: reservation.id,
      property_id: property.id,
      first_name: g.first_name.trim(),
      last_name: g.last_name.trim(),
      birth_date: g.birth_date || null,
      birth_place: g.birth_place?.trim() || null,
      nationality: g.nationality?.trim() || null,
      profession: g.profession?.trim() || null,
      home_address: g.home_address?.trim() || null,
      id_type: g.id_type,
      id_number: g.id_number?.trim() || null,
      id_issued_date: g.id_issued_date || null,
      id_issued_place: g.id_issued_place?.trim() || null,
      is_main: i === 0,
      position: i,
    }))
    // Remplacement complet de la liste : simple et sans état incohérent.
    const del = await supabase.from('reservation_guests').delete().eq('reservation_id', reservation.id)
    if (del.error) {
      setError(del.error.message)
      setSaving(false)
      return false
    }
    const ins = await supabase.from('reservation_guests').insert(rows).select('*').order('position')
    setSaving(false)
    if (ins.error) {
      setError(ins.error.message)
      return false
    }
    if (ins.data) setGuests(ins.data as ReservationGuest[])
    return true
  }

  const print = async () => {
    const ok = await save()
    if (!ok) return
    const labels: Record<string, string> = {
      title: t('police.title'),
      lastName: t('police.lastName'),
      firstName: t('police.firstName'),
      birthDate: t('police.birthDate'),
      birthPlace: t('police.birthPlace'),
      nationality: t('police.nationality'),
      profession: t('police.profession'),
      homeAddress: t('police.homeAddress'),
      idType: t('police.idType'),
      idNumber: t('police.idNumber'),
      idIssuedDate: t('police.idIssuedDate'),
      idIssuedPlace: t('police.idIssuedPlace'),
      room: t('police.room'),
      guestsCount: t('police.guestsCount'),
      arrival: t('police.arrival'),
      departure: t('police.departure'),
      signature: t('police.signature'),
      hotelStamp: t('police.hotelStamp'),
      id_cin: t('police.id_cin'),
      id_passport: t('police.id_passport'),
      id_other: t('police.id_other'),
    }
    const html = buildPrintHtml(guests, reservation, property?.name ?? '', propertyAddress, roomName, labels)
    const w = window.open('', '_blank')
    if (!w) {
      setError(t('police.popupBlocked'))
      return
    }
    w.document.write(html)
    w.document.close()
  }

  const text = (i: number, field: keyof GuestDraft, label: string, type: 'text' | 'date' = 'text') => (
    <div>
      <label className="label">{label}</label>
      <input
        className="input"
        type={type}
        value={(guests[i][field] as string | null) ?? ''}
        onChange={(e) => set(i, field, e.target.value || null)}
      />
    </div>
  )

  return (
    <Dialog onClose={onClose} className="rounded-2xl bg-white p-5 shadow-xl sm:max-w-2xl" label={t('police.title')}>
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="me-auto">
            <h2 className="text-lg font-semibold text-ink">{t('police.title')}</h2>
            <p className="text-xs text-stone-500">
              {reservation.guest_name} · {roomName} · {fmtDate(reservation.check_in)} → {fmtDate(reservation.check_out)}
            </p>
          </div>
          <button className="text-stone-400 hover:text-ink" onClick={onClose} aria-label={t("common.cancel")}>
            ✕
          </button>
        </div>

        <p className="rounded-xl bg-sand-50 px-3 py-2 text-xs text-stone-600 ring-1 ring-sand-200/70">{t('police.hint')}</p>

        {loading ? (
          <div className="py-6 text-center text-sm text-stone-400">{t('common.loading')}</div>
        ) : (
          guests.map((g, i) => (
            <fieldset key={g.id ?? `new-${i}`} className="space-y-3 rounded-2xl border border-sand-200 p-3">
              <legend className="px-1 text-sm font-medium text-ink">
                {t('police.guestN', { n: i + 1 })}
                {i === 0 ? ` · ${t('police.mainGuest')}` : ''}
              </legend>
              <div className="grid grid-cols-2 gap-3">
                {text(i, 'last_name', t('police.lastName'))}
                {text(i, 'first_name', t('police.firstName'))}
                {text(i, 'birth_date', t('police.birthDate'), 'date')}
                {text(i, 'birth_place', t('police.birthPlace'))}
                {text(i, 'nationality', t('police.nationality'))}
                {text(i, 'profession', t('police.profession'))}
              </div>
              {text(i, 'home_address', t('police.homeAddress'))}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">{t('police.idType')}</label>
                  <select
                    className="input"
                    value={g.id_type}
                    onChange={(e) => set(i, 'id_type', e.target.value as IdDocumentType)}
                  >
                    <option value="cin">{t('police.id_cin')}</option>
                    <option value="passport">{t('police.id_passport')}</option>
                    <option value="other">{t('police.id_other')}</option>
                  </select>
                </div>
                {text(i, 'id_number', t('police.idNumber'))}
                {text(i, 'id_issued_date', t('police.idIssuedDate'), 'date')}
                {text(i, 'id_issued_place', t('police.idIssuedPlace'))}
              </div>
              {guests.length > 1 && (
                <button className="text-xs font-medium text-red-600 hover:underline" onClick={() => removeGuest(i)}>
                  {t('police.removeGuest')}
                </button>
              )}
            </fieldset>
          ))
        )}

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200">{error}</p>}

        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-ghost" onClick={addGuest} disabled={loading}>
            + {t('police.addGuest')}
          </button>
          <div className="ms-auto flex gap-2">
            <button className="btn-ghost" onClick={async () => (await save()) && onClose()} disabled={saving || loading}>
              {t('common.save')}
            </button>
            <button className="btn-primary" onClick={print} disabled={saving || loading}>
              🖨 {t('police.print')}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
