import { format, parseISO } from 'date-fns'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams, useSearchParams } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo, Wordmark } from '../components/Layout'
import { supabase } from '../lib/supabase'
import type { IdDocumentType } from '../lib/types'

interface Traveller {
  first_name: string
  last_name: string
  birth_date: string | null
  birth_place: string | null
  nationality: string | null
  profession: string | null
  home_address: string | null
  id_type: IdDocumentType
  id_number: string | null
  id_issued_date: string | null
  id_issued_place: string | null
  gender?: 'M' | 'F' | null
  residence_country?: string | null
  children_count?: number | null
  photo_path?: string | null
  has_photo?: boolean
  photoFile?: File | null
  photoPreview?: string | null
}

interface Data {
  property: string
  city: string | null
  whatsapp: string | null
  guest: string
  room: string
  check_in: string
  check_out: string
  guests: number
  language: string
  submitted: boolean
  travellers: Traveller[]
}

const emptyTraveller = (): Traveller => ({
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
  gender: null,
  residence_country: null,
  children_count: null,
})

/** Page d'enregistrement en ligne du voyageur (sans compte, via son lien privé). */
export function CheckinPublic() {
  const { token = '' } = useParams()
  const [params] = useSearchParams()
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<Data | null | undefined>(undefined)
  const [travellers, setTravellers] = useState<Traveller[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  // langue du voyageur (?lang=en), sans changer la langue mémorisée de l'appareil
  useEffect(() => {
    const l = params.get('lang')
    if (l && ['fr', 'en', 'ar'].includes(l)) {
      const saved = localStorage.getItem('lang')
      i18n.changeLanguage(l)
      return () => {
        if (saved) i18n.changeLanguage(saved)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    supabase.rpc('checkin_public', { p_token: token }).then(({ data: d }) => {
      const dd = (d as Data | null) ?? null
      setData(dd)
      if (dd) {
        if (dd.travellers?.length) setTravellers(dd.travellers)
        else {
          const n = Math.max(1, Math.min(dd.guests || 1, 12))
          setTravellers(Array.from({ length: n }, emptyTraveller))
        }
      }
    })
  }, [token])

  const set = (i: number, field: keyof Traveller, value: string | number | File | null) =>
    setTravellers((ts) => ts.map((g, j) => (j === i ? { ...g, [field]: value } : g)))

  const onPhoto = (i: number, file: File | null) => {
    if (!file) return
    setTravellers((ts) =>
      ts.map((g, j) => (j === i ? { ...g, photoFile: file, photoPreview: URL.createObjectURL(file) } : g)),
    )
  }

  const submit = async () => {
    setSending(true)
    setError(null)
    try {
      const payload: Record<string, unknown>[] = []
      for (let i = 0; i < travellers.length; i++) {
        const g = travellers[i]
        let photoPath: string | null = g.photo_path ?? null
        if (g.photoFile) {
          const ext = (g.photoFile.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
          photoPath = `${token}/${i}-${Date.now()}.${ext || 'jpg'}`
          const up = await supabase.storage.from('guest-ids').upload(photoPath, g.photoFile, { upsert: true })
          if (up.error) throw new Error(up.error.message)
        }
        payload.push({
          first_name: g.first_name,
          last_name: g.last_name,
          birth_date: g.birth_date,
          birth_place: g.birth_place,
          nationality: g.nationality,
          profession: g.profession,
          home_address: g.home_address,
          id_type: g.id_type,
          id_number: g.id_number,
          id_issued_date: g.id_issued_date,
          id_issued_place: g.id_issued_place,
          gender: g.gender ?? null,
          residence_country: g.residence_country,
          children_count: g.children_count ?? null,
          photo_path: photoPath,
        })
      }
      const { error } = await supabase.rpc('checkin_submit', { p_token: token, p_guests: payload })
      if (error) throw new Error(error.message)
      setDone(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('checkin.error'))
    }
    setSending(false)
  }

  const text = (i: number, field: keyof Traveller, label: string, type: 'text' | 'date' = 'text') => (
    <div>
      <label className="label">{label}</label>
      <input
        className="input"
        type={type}
        value={(travellers[i][field] as string | null) ?? ''}
        onChange={(e) => set(i, field, e.target.value || null)}
      />
    </div>
  )

  return (
    <div className="checkin-page mx-auto min-h-dvh w-full max-w-xl px-4 py-6">
      <style>{`.checkin-page .label { color: #111111; font-weight: 700; }`}</style>
      <div className="mb-5 flex items-center justify-between">
        <span className="flex items-center gap-2.5">
          <Logo className="h-10 w-10 shrink-0" />
          <Wordmark className="text-xl text-ink" />
        </span>
        <LanguageSwitcher />
      </div>

      {data === undefined ? (
        <p className="py-10 text-center text-sm text-stone-400">{t('common.loading')}</p>
      ) : data === null ? (
        <div className="rounded-2xl bg-white p-6 text-center ring-1 ring-sand-200/70">
          <p className="font-medium text-ink">{t('checkin.notFound')}</p>
          <p className="mt-1 text-sm text-stone-500">{t('checkin.notFoundHint')}</p>
        </div>
      ) : done ? (
        <div className="rounded-2xl bg-white p-6 text-center ring-1 ring-sand-200/70">
          <p className="text-3xl">✅</p>
          <p className="mt-2 font-medium text-ink">{t('checkin.doneTitle')}</p>
          <p className="mt-1 text-sm text-stone-500">{t('checkin.doneBody', { property: data.property })}</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white p-5 ring-1 ring-sand-200/70">
            <h1 className="text-xl font-semibold text-ink">{t('checkin.title', { property: data.property })}</h1>
            <p className="mt-1 text-sm text-stone-600">
              {data.room} · {format(parseISO(data.check_in), 'dd/MM/yyyy')} → {format(parseISO(data.check_out), 'dd/MM/yyyy')}
            </p>
            <p className="mt-2 text-sm text-stone-500">{t('checkin.intro')}</p>
            {data.submitted && (
              <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200">
                {t('checkin.alreadySubmitted')}
              </p>
            )}
          </div>

          {travellers.map((g, i) => (
            <fieldset key={i} className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-sand-200/70">
              <legend className="sr-only">
                {t('police.guestN', { n: i + 1 })}
                {i === 0 ? ` · ${t('police.mainGuest')}` : ''}
              </legend>
              <div className="-mx-4 -mt-4 rounded-t-2xl bg-[#093a2e] px-4 py-2.5 text-sm font-semibold text-[#d9a441]">
                {t('police.guestN', { n: i + 1 })}
                {i === 0 ? ` · ${t('police.mainGuest')}` : ''}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {text(i, 'last_name', t('police.lastName'))}
                {text(i, 'first_name', t('police.firstName'))}
                {text(i, 'birth_date', t('police.birthDate'), 'date')}
                {text(i, 'birth_place', t('police.birthPlace'))}
                {text(i, 'nationality', t('police.nationality'))}
                {text(i, 'profession', t('police.profession'))}
                <div>
                  <label className="label">{t('police.gender')}</label>
                  <select
                    className="input"
                    value={g.gender ?? ''}
                    onChange={(e) => set(i, 'gender', (e.target.value || null) as 'M' | 'F' | null)}
                  >
                    <option value="">—</option>
                    <option value="M">{t('police.genderM')}</option>
                    <option value="F">{t('police.genderF')}</option>
                  </select>
                </div>
                {text(i, 'residence_country', t('police.residenceCountry'))}
                <div>
                  <label className="label">{t('police.childrenCount')}</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    value={g.children_count ?? ''}
                    onChange={(e) => set(i, 'children_count', e.target.value === '' ? null : Number(e.target.value))}
                  />
                </div>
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
              <div>
                <label className="label">{t('checkin.photoLabel')}</label>
                {g.photoPreview ? (
                  <img src={g.photoPreview} alt="" className="mb-2 max-h-48 w-full rounded-xl object-cover ring-1 ring-sand-200" />
                ) : g.has_photo ? (
                  <p className="mb-2 text-xs text-emerald-700">✅ {t('checkin.photoReceived')}</p>
                ) : null}
                <label
                  htmlFor={`photo-cam-${i}`}
                  className="flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50/50 px-4 py-5 text-center active:bg-brand-50"
                >
                  <span className="text-3xl" aria-hidden>
                    📷
                  </span>
                  <span className="text-sm font-semibold text-brand-700">
                    {g.photoPreview || g.has_photo ? t('checkin.retake') : t('checkin.takePhoto')}
                  </span>
                  <span className="text-xs text-stone-500">{t('checkin.photoHint')}</span>
                </label>
                <input
                  id={`photo-cam-${i}`}
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => onPhoto(i, e.target.files?.[0] ?? null)}
                />
                <label htmlFor={`photo-gal-${i}`} className="mt-2 block cursor-pointer text-center text-xs font-medium text-brand-600 underline">
                  {t('checkin.fromGallery')}
                </label>
                <input
                  id={`photo-gal-${i}`}
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  onChange={(e) => onPhoto(i, e.target.files?.[0] ?? null)}
                />
              </div>
              {travellers.length > 1 && (
                <button
                  className="text-xs font-medium text-red-600 hover:underline"
                  onClick={() => setTravellers((ts) => ts.filter((_, j) => j !== i))}
                >
                  {t('police.removeGuest')}
                </button>
              )}
            </fieldset>
          ))}

          <button className="btn-ghost" onClick={() => setTravellers((ts) => [...ts, emptyTraveller()])}>
            + {t('police.addGuest')}
          </button>

          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200">{error}</p>}

          <button className="btn-primary w-full" onClick={submit} disabled={sending}>
            {sending ? t('common.loading') : t('checkin.submit')}
          </button>
          <p className="text-center text-xs text-stone-400">{t('checkin.privacy')}</p>
        </div>
      )}
    </div>
  )
}
