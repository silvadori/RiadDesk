import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams, useSearchParams } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo } from '../components/Layout'
import { supabase } from '../lib/supabase'
import { Dialog } from '../components/Modal'

interface Person {
  id: string
  name: string
  team?: string
  has_pin: boolean
  open_since: string | null
  done_today?: boolean
}
interface Board {
  property: string
  require_device: boolean
  require_gps: boolean
  me: Person | null
  staff: Person[]
}
type Result =
  { kind: 'in'; name: string; at: string; forgot: boolean } | { kind: 'out'; name: string; at: string; minutes: number } | { kind: 'error'; text: string }
interface Device {
  key: string
  name: string
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const duration = (m: number) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
const storeKey = (token: string) => `rdClockDevice:${token}`

function readDevice(token: string): Device | null {
  try {
    return JSON.parse(localStorage.getItem(storeKey(token)) ?? 'null')
  } catch {
    return null
  }
}

/** Clé secrète du téléphone (jamais envoyée en clair ailleurs que pour pointer) */
function newKey() {
  const b = new Uint8Array(32)
  crypto.getRandomValues(b)
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

/** Nom lisible du téléphone : modèle si le navigateur le donne, sinon système + navigateur */
async function deviceLabel() {
  const ua = navigator.userAgent
  let model = ''
  try {
    const uad = (navigator as Navigator & { userAgentData?: { getHighEntropyValues: (h: string[]) => Promise<{ model?: string; platform?: string }> } })
      .userAgentData
    if (uad) model = (await uad.getHighEntropyValues(['model'])).model ?? ''
  } catch {
    /* modèle indisponible */
  }
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : 'Téléphone'
  if (!model) model = ua.match(/Android [\d.]+; ([^;)]+)/)?.[1]?.replace(/ Build.*/, '') ?? ''
  const browser = /SamsungBrowser/.test(ua)
    ? 'Samsung Internet'
    : /CriOS|Chrome/.test(ua)
      ? 'Chrome'
      : /FxiOS|Firefox/.test(ua)
        ? 'Firefox'
        : /Safari/.test(ua)
          ? 'Safari'
          : ''
  return [os, model && model !== os ? model : '', browser && `· ${browser}`].filter(Boolean).join(' ')
}

function position(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('unsupported'))
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 })
  })
}

/** Pointage des employés : téléphone personnel lié (ou borne partagée), code personnel, position au riad */
export function TimeClockApp() {
  const { token = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const activation = params.get('activer')
  const { t, i18n } = useTranslation()
  const [device, setDevice] = useState<Device | null>(() => readDevice(token))
  const [board, setBoard] = useState<Board | null | undefined>(undefined)
  const [now, setNow] = useState(new Date())
  const [who, setWho] = useState<Person | null>(null)
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState<false | 'gps' | 'send'>(false)
  const [pinError, setPinError] = useState<string | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [actError, setActError] = useState<string | null>(null)
  const [justLinked, setJustLinked] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('clock_board', { p_token: token, p_device_key: device?.key ?? null })
    setBoard((data as Board | null) ?? null)
  }, [token, device])

  useEffect(() => {
    load()
    const a = setInterval(load, 60_000)
    const b = setInterval(() => setNow(new Date()), 1000)
    return () => {
      clearInterval(a)
      clearInterval(b)
    }
  }, [load])

  useEffect(() => {
    if (board) document.title = `${board.property} · ${t('clock.title')}`
  }, [board, t])

  useEffect(() => {
    if (!result) return
    const id = setTimeout(() => setResult(null), result.kind === 'error' ? 8000 : 5000)
    return () => clearTimeout(id)
  }, [result])

  const close = () => {
    setWho(null)
    setPin('')
    setPinError(null)
  }

  /** Liaison du téléphone avec le lien reçu du gérant */
  async function activate() {
    if (!activation) return
    setActError(null)
    const key = newKey()
    const { data, error } = await supabase.rpc('clock_device_activate', { p_token: token, p_code: activation, p_device_key: key, p_label: await deviceLabel() })
    if (error) return setActError(error.message.includes('expired') ? t('clock.actExpired') : t('clock.actInvalid'))
    const d = { key, name: (data as { name: string }).name }
    try {
      localStorage.setItem(storeKey(token), JSON.stringify(d))
    } catch {
      /* stockage indisponible */
    }
    setDevice(d)
    params.delete('activer')
    setParams(params, { replace: true })
    setJustLinked(true)
  }

  async function submit(code = pin) {
    if (!who || code.length < 4 || busy || !board) return
    let lat: number | null = null
    let lng: number | null = null
    let acc: number | null = null
    if (board.require_gps) {
      setBusy('gps')
      try {
        const p = await position()
        lat = p.coords.latitude
        lng = p.coords.longitude
        acc = p.coords.accuracy
      } catch (e) {
        setBusy(false)
        close()
        const denied = (e as GeolocationPositionError)?.code === 1
        return setResult({ kind: 'error', text: denied ? t('clock.gpsDenied') : t('clock.gpsFailed') })
      }
    }
    setBusy('send')
    const { data, error } = await supabase.rpc('clock_punch', {
      p_token: token,
      p_staff: who.id,
      p_pin: code,
      p_device_key: device?.key ?? null,
      p_lat: lat,
      p_lng: lng,
      p_accuracy: acc,
    })
    setBusy(false)
    if (error) {
      const m = error.message
      const text = m.includes('locked')
        ? t('clock.locked')
        : m.includes('no pin')
          ? t('clock.noPin')
          : m.includes('too soon')
            ? t('clock.tooSoon')
            : m.includes('already today')
              ? t('clock.alreadyToday')
              : m.includes('wrong device') || m.includes('no device')
                ? t('clock.wrongDevice')
                : m.includes('no gps')
                  ? t('clock.gpsFailed')
                  : t('clock.error')
      close()
      setResult({ kind: 'error', text })
      load()
      return
    }
    const r = data as {
      error?: string
      remaining?: number
      distance?: number
      radius?: number
      action?: 'in' | 'out'
      at?: string
      minutes?: number
      forgot?: boolean
    }
    if (r.error === 'too far') {
      close()
      return setResult({ kind: 'error', text: t('clock.tooFar', { distance: r.distance, radius: r.radius }) })
    }
    if (r.error) {
      setPin('')
      setPinError(r.remaining ? t('clock.badPin', { count: r.remaining }) : t('clock.locked'))
      if (!r.remaining) close()
      return
    }
    const name = who.name.split(' ')[0]
    close()
    setResult(r.action === 'out' ? { kind: 'out', name, at: r.at!, minutes: r.minutes ?? 0 } : { kind: 'in', name, at: r.at!, forgot: !!r.forgot })
    load()
  }

  const press = (d: string) => {
    setPinError(null)
    if (d === '⌫') return setPin((p) => p.slice(0, -1))
    if (d === 'OK') return submit()
    setPin((p) => (p + d).slice(0, 6))
  }

  if (board === undefined) return <div className="flex min-h-screen items-center justify-center text-stone-400">{t('common.loading')}</div>
  if (board === null)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-sand-100 p-8 text-center">
        <Logo className="h-12 w-12" />
        <p className="text-stone-600">{t('clock.notFound')}</p>
      </div>
    )

  const locale = i18n.language.startsWith('ar') ? 'ar-MA' : i18n.language.startsWith('en') ? 'en-GB' : 'fr-FR'
  const me = board.me
  const card = 'rounded-3xl bg-white p-7 text-center shadow-sm ring-1 ring-sand-200/70'

  let content
  if (result) {
    content = (
      <button onClick={() => setResult(null)} className={`w-full ${card} ${result.kind === 'error' ? 'bg-red-50 ring-red-200' : ''}`}>
        <div className="text-6xl">{result.kind === 'in' ? '👋' : result.kind === 'out' ? '🌙' : '⚠️'}</div>
        {result.kind === 'error' ? (
          <p className="mt-4 text-lg font-medium text-red-700">{result.text}</p>
        ) : (
          <>
            <h1 className="mt-4 font-display text-3xl font-semibold text-ink">
              {result.kind === 'in' ? t('clock.hello', { name: result.name }) : t('clock.bye', { name: result.name })}
            </h1>
            <p className="mt-2 text-lg text-ink-soft">
              {result.kind === 'in'
                ? t('clock.inAt', { time: time(result.at) })
                : t('clock.outAt', { time: time(result.at), duration: duration(result.minutes) })}
            </p>
            {result.kind === 'in' && result.forgot && <p className="mt-3 text-sm text-amber-700">{t('clock.forgot')}</p>}
          </>
        )}
        <p className="mt-6 text-xs text-stone-400">{t('clock.tapToContinue')}</p>
      </button>
    )
  } else if (activation) {
    // lien d'activation reçu du gérant
    content = (
      <div className={`${card} space-y-4`}>
        <div className="text-5xl">📱</div>
        <h1 className="font-display text-2xl font-semibold text-ink">{t('clock.actTitle')}</h1>
        <p className="text-ink-soft">{t('clock.actHelp', { property: board.property })}</p>
        {actError && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{actError}</p>}
        <button className="btn-primary w-full py-3.5 text-base" onClick={activate}>
          {t('clock.actButton')}
        </button>
      </div>
    )
  } else if (board.require_device) {
    if (!me) {
      content = (
        <div className={`${card} space-y-3`}>
          <div className="text-5xl">🔒</div>
          <h1 className="font-display text-xl font-semibold text-ink">{t('clock.notLinkedTitle')}</h1>
          <p className="text-ink-soft">{t('clock.notLinked')}</p>
        </div>
      )
    } else {
      const finished = !me.open_since && me.done_today
      content = (
        <div className={`${card} space-y-5`}>
          {justLinked && <p className="rounded-xl bg-zellige-50 p-3 text-sm font-medium text-zellige-700">✓ {t('clock.linked')}</p>}
          <div
            className={`mx-auto flex h-20 w-20 items-center justify-center rounded-full text-3xl font-semibold text-white ${me.open_since ? 'bg-zellige-500' : 'bg-stone-300'}`}
          >
            {me.name.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h1 className="font-display text-2xl font-semibold text-ink">{t('clock.hello', { name: me.name })}</h1>
            <p className={`mt-1 text-sm font-medium ${me.open_since ? 'text-zellige-700' : 'text-stone-500'}`}>
              {me.open_since ? t('clock.onDutySince', { time: time(me.open_since) }) : finished ? t('clock.dayDone') : t('clock.notIn')}
            </p>
          </div>
          {finished ? (
            <p className="rounded-2xl bg-sand-50 p-4 text-sm text-ink-soft">{t('clock.dayDoneHelp')}</p>
          ) : (
            <button
              onClick={() => setWho(me)}
              className={`w-full rounded-2xl py-5 text-xl font-semibold text-white shadow-sm motion-safe:active:scale-[0.99] ${me.open_since ? 'bg-ink' : 'bg-zellige-500'}`}
            >
              {me.open_since ? `🌙 ${t('clock.punchOut')}` : `👋 ${t('clock.punchIn')}`}
            </button>
          )}
          {board.require_gps && <p className="text-xs text-stone-500">📍 {t('clock.gpsNote')}</p>}
        </div>
      )
    }
  } else {
    // borne partagée (tablette de la réception)
    content = (
      <>
        <p className="mb-3 rounded-2xl bg-white px-4 py-3 text-center text-sm text-ink-soft shadow-sm ring-1 ring-sand-200/70">{t('clock.pickName')}</p>
        {board.staff.length === 0 ? (
          <p className="rounded-2xl bg-white p-8 text-center text-stone-500">{t('clock.noStaff')}</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {board.staff.map((p) => (
              <button
                key={p.id}
                onClick={() => setWho(p)}
                className={`flex flex-col items-center gap-2 rounded-2xl bg-white p-4 text-center shadow-sm ring-1 transition motion-safe:active:scale-[0.98] ${p.open_since ? 'ring-2 ring-zellige-500' : 'ring-sand-200/70'}`}
              >
                <span
                  className={`flex h-14 w-14 items-center justify-center rounded-full text-lg font-semibold text-white ${p.open_since ? 'bg-zellige-500' : 'bg-stone-300'}`}
                >
                  {p.name
                    .split(' ')
                    .map((x) => x[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
                <span className="font-semibold text-ink">{p.name}</span>
                <span className="text-xs text-stone-500">{t(`shift.team_${p.team}`, { defaultValue: p.team })}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${p.open_since ? 'bg-zellige-50 text-zellige-700' : 'bg-sand-100 text-stone-500'}`}
                >
                  {p.open_since ? t('clock.onDutySince', { time: time(p.open_since) }) : t('clock.notIn')}
                </span>
              </button>
            ))}
          </div>
        )}
      </>
    )
  }

  return (
    <div className="min-h-screen bg-sand-100">
      <header className="bg-ink px-5 pt-5 pb-8 text-sand-100">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <Logo className="h-9 w-9" />
          <div className="min-w-0 flex-1">
            <div className="text-xs tracking-[0.14em] text-sand-200/80 uppercase">{t('clock.title')}</div>
            <div className="truncate font-display text-lg font-semibold">{board.property}</div>
          </div>
          <div className="text-ink">
            <LanguageSwitcher />
          </div>
        </div>
        <div className="mx-auto mt-6 max-w-3xl text-center">
          <div className="font-display text-6xl font-semibold tabular-nums" dir="ltr">
            {now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
          </div>
          <div className="mt-1 text-sand-200/90 first-letter:uppercase">
            {now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
        </div>
      </header>

      <main className="mx-auto -mt-4 max-w-md px-4 pb-10 sm:max-w-3xl">{content}</main>

      {/* Saisie du code personnel */}
      {who && (
        <Dialog
          onClose={() => !busy && close()}
          dismissible={!busy}
          label={who.name}
          frame="mx-auto mt-auto mb-4 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto backdrop:bg-ink/50 sm:m-auto"
          className="rounded-3xl bg-white p-6 shadow-xl"
        >
            <div className="text-center">
              <div className="font-display text-xl font-semibold text-ink">{who.name}</div>
              <div className="mt-1 text-sm text-stone-500">{who.open_since ? t('clock.willOut') : t('clock.willIn')}</div>
            </div>
            {!who.has_pin ? (
              <p className="mt-5 rounded-xl bg-amber-50 p-3 text-center text-sm text-amber-800">{t('clock.noPin')}</p>
            ) : busy === 'gps' ? (
              <p className="mt-6 rounded-xl bg-sand-50 p-4 text-center text-sm text-ink-soft">📍 {t('clock.locating')}</p>
            ) : (
              <>
                <div className="mt-5 flex justify-center gap-3" dir="ltr">
                  {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
                    <span key={i} className={`h-4 w-4 rounded-full ${i < pin.length ? 'bg-ink' : 'bg-sand-200'}`} />
                  ))}
                </div>
                <p className="mt-2 h-5 text-center text-sm text-red-600">{pinError}</p>
                <div className="mt-2 grid grid-cols-3 gap-2" dir="ltr">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      disabled={!!busy || (d === 'OK' && pin.length < 4)}
                      onClick={() => press(d)}
                      className={`h-16 rounded-2xl text-2xl font-semibold transition motion-safe:active:scale-95 disabled:opacity-40 ${
                        d === 'OK' ? 'bg-zellige-500 text-white' : d === '⌫' ? 'bg-sand-100 text-ink-soft' : 'bg-sand-50 text-ink ring-1 ring-sand-200'
                      }`}
                    >
                      {busy === 'send' && d === 'OK' ? '…' : d}
                    </button>
                  ))}
                </div>
              </>
            )}
            {!busy && (
              <button className="mt-4 w-full text-sm text-stone-500" onClick={close}>
                {t('common.cancel')}
              </button>
            )}
        </Dialog>
      )}
    </div>
  )
}
