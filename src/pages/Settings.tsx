import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { PageHeader, Segmented } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import { LANGS, type Lang } from '../lib/types'
import { Billing } from './Billing'
import { HotelRunnerSettings } from '../components/HotelRunnerSettings'
import { TeamAccess } from '../components/TeamAccess'
import { WhatsAppAlerts } from '../components/WhatsAppAlerts'
import { confirmDialog } from '../lib/dialog'
import { ADMIN_NOTIF_TYPES, NOTIF_TYPES } from '../components/Notifications'
import { desktopEnabled, desktopPermission, disablePush, enablePush, getPushSubscription, pushSupported, requestDesktopPermission, showDesktop, type DesktopPermission } from '../lib/desktopNotify'

const TABS = ['profile', 'riad', 'team', 'notifications', 'channels', 'subscription'] as const
/** Onglets réservés au propriétaire du riad */
const OWNER_TABS: Tab[] = ['riad', 'team', 'channels', 'subscription']
type Tab = (typeof TABS)[number]

export function Settings() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const { isOwner, accessReady } = useApp()
  const tabs = TABS.filter((x) => isOwner || !OWNER_TABS.includes(x))
  const tab = (tabs.includes(params.get('tab') as Tab) ? params.get('tab') : 'profile') as Tab
  if (!accessReady) return null

  return (
    <div>
      <PageHeader title={t('nav.settings')} subtitle={t('settings.subtitle')} />
      <div className="mb-6 overflow-x-auto">
        <Segmented value={tab} onChange={(v) => setParams({ tab: v })} options={tabs.map((x) => ({ value: x, label: t(`settings.tab_${x}`) }))} />
      </div>
      {tab === 'profile' && <Profile />}
      {tab === 'profile' && !isOwner && <LeaveProperty />}
      {tab === 'team' && <TeamAccess />}
      {tab === 'notifications' && <NotificationSettings />}
      {tab === 'notifications' && isOwner && <WhatsAppAlerts />}
      {tab === 'riad' && <RiadSettings />}
      {tab === 'channels' && <HotelRunnerSettings />}
      {tab === 'subscription' && <Billing embedded />}
    </div>
  )
}

/** Collaborateur : quitter le riad (ses accès sont retirés) */
function LeaveProperty() {
  const { t } = useTranslation()
  const { property } = useApp()
  if (!property) return null
  return (
    <div className="card mt-6 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-stone-600">{t('team.leaveHelp', { property: property.name })}</p>
      <button
        className="text-sm text-red-600 hover:underline"
        onClick={async () => {
          if (!(await confirmDialog(t('team.leaveConfirm', { property: property.name }), { danger: true }))) return
          await supabase.rpc('leave_property', { p_property: property.id })
          localStorage.removeItem('propertyId')
          window.location.href = '/'
        }}
      >
        {t('team.leave')}
      </button>
    </div>
  )
}

function Msg({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null
  return <p className={`rounded-xl px-4 py-2 text-sm ${msg.ok ? 'bg-zellige-50 text-zellige-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>
}

function Profile() {
  const { t, i18n } = useTranslation()
  const { session } = useApp()
  const [name, setName] = useState((session?.user.user_metadata?.full_name as string) ?? '')
  const [pwd, setPwd] = useState('')
  const [pwd2, setPwd2] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pwdMsg, setPwdMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (window.location.hash === '#password') document.getElementById('password')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [])

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.updateUser({ data: { full_name: name.trim() } })
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: t('acc.saved') })
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault()
    if (pwd.length < 8) return setPwdMsg({ ok: false, text: t('settings.pwdTooShort') })
    if (pwd !== pwd2) return setPwdMsg({ ok: false, text: t('settings.pwdMismatch') })
    const { error } = await supabase.auth.updateUser({ password: pwd })
    if (error) return setPwdMsg({ ok: false, text: error.message })
    setPwd('')
    setPwd2('')
    setPwdMsg({ ok: true, text: t('settings.pwdChanged') })
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={saveProfile} className="card space-y-4">
        <h2 className="font-display text-xl font-semibold">{t('settings.profileTitle')}</h2>
        <label className="block">
          <span className="label">{t('settings.displayName')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Younes ADIL" />
        </label>
        <label className="block">
          <span className="label">{t('auth.email')}</span>
          <input className="input bg-sand-50" dir="ltr" value={session?.user.email ?? ''} readOnly />
        </label>
        <label className="block">
          <span className="label">{t('settings.language')}</span>
          <select className="input" value={i18n.language} onChange={(e) => i18n.changeLanguage(e.target.value)}>
            {LANGS.map((l: Lang) => (
              <option key={l} value={l}>
                {t(`lang.${l}`)}
              </option>
            ))}
          </select>
        </label>
        <Msg msg={msg} />
        <button className="btn-primary">{t('common.save')}</button>
      </form>

      <form id="password" onSubmit={changePassword} className="card scroll-mt-6 space-y-4">
        <h2 className="font-display text-xl font-semibold">{t('settings.myPassword')}</h2>
        <label className="block">
          <span className="label">{t('settings.newPassword')}</span>
          <input className="input" type="password" autoComplete="new-password" minLength={8} required value={pwd} onChange={(e) => setPwd(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">{t('settings.confirmPassword')}</span>
          <input className="input" type="password" autoComplete="new-password" minLength={8} required value={pwd2} onChange={(e) => setPwd2(e.target.value)} />
        </label>
        <p className="text-xs text-stone-500">{t('settings.pwdHelp')}</p>
        <Msg msg={pwdMsg} />
        <button className="btn-primary">{t('settings.changePassword')}</button>
      </form>
    </div>
  )
}

function RiadSettings() {
  const { t } = useTranslation()
  const { property, reloadProperties } = useApp()
  const [form, setForm] = useState({
    name: property?.name ?? '',
    city: property?.city ?? '',
    whatsapp_phone: property?.whatsapp_phone ?? '',
    default_language: (property?.default_language ?? 'fr') as Lang,
    manager_first_name: property?.manager_first_name ?? '',
    manager_last_name: property?.manager_last_name ?? '',
  })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!property) return
    const { data, error } = await supabase
      .from('properties')
      .update({
        name: form.name.trim(),
        city: form.city.trim(),
        whatsapp_phone: form.whatsapp_phone || null,
        default_language: form.default_language,
        manager_first_name: form.manager_first_name.trim() || null,
        manager_last_name: form.manager_last_name.trim() || null,
      })
      .eq('id', property.id)
      .select('id')
    if (error) return setMsg({ ok: false, text: error.message })
    if (!data?.length) return setMsg({ ok: false, text: t('hr2.notAllowed') })
    setMsg({ ok: true, text: t('acc.saved') })
    reloadProperties()
  }

  return (
    <form onSubmit={save} className="card max-w-2xl space-y-4">
      <h2 className="font-display text-xl font-semibold">{t('settings.riadTitle')}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className="label">{t('onboarding.name')}</span>
          <input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label>
          <span className="label">{t('onboarding.city')}</span>
          <input className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
        </label>
        <label>
          <span className="label">{t('onboarding.whatsapp')}</span>
          <input className="input" dir="ltr" value={form.whatsapp_phone} onChange={(e) => setForm({ ...form, whatsapp_phone: e.target.value })} />
        </label>
        <label>
          <span className="label">{t('onboarding.language')}</span>
          <select className="input" value={form.default_language} onChange={(e) => setForm({ ...form, default_language: e.target.value as Lang })}>
            {LANGS.map((l) => (
              <option key={l} value={l}>
                {t(`lang.${l}`)}
              </option>
            ))}
          </select>
        </label>
        <div className="eyebrow border-t border-sand-100 pt-4 sm:col-span-2">{t('settings.manager')}</div>
        <label>
          <span className="label">{t('hr2.firstName')}</span>
          <input className="input" maxLength={80} autoComplete="given-name" value={form.manager_first_name} onChange={(e) => setForm({ ...form, manager_first_name: e.target.value })} />
        </label>
        <label>
          <span className="label">{t('hr2.lastName')}</span>
          <input className="input" maxLength={80} autoComplete="family-name" value={form.manager_last_name} onChange={(e) => setForm({ ...form, manager_last_name: e.target.value })} />
        </label>
      </div>
      <p className="text-xs text-stone-500">{t('settings.legalHint')}</p>
      <Msg msg={msg} />
      <button className="btn-primary">{t('common.save')}</button>
    </form>
  )
}

function NotificationSettings() {
  const { t, i18n } = useTranslation()
  const { isAdmin } = useApp()
  const [disabled, setDisabled] = useState<string[] | null>(null)
  const [sound, setSound] = useState(localStorage.getItem('notifSound') !== 'off')
  const [permission, setPermission] = useState<DesktopPermission>(desktopPermission())
  const [desktop, setDesktop] = useState(desktopEnabled())
  const [testMsg, setTestMsg] = useState<string | null>(null)
  // Web Push : null = vérification en cours
  const [push, setPush] = useState<boolean | null>(null)
  const [pushBusy, setPushBusy] = useState(false)

  useEffect(() => {
    getPushSubscription().then((s) => setPush(!!s), () => setPush(false))
  }, [permission, desktop])

  async function togglePush(on: boolean) {
    setPushBusy(true)
    setTestMsg(null)
    if (on) {
      const ok = await enablePush(i18n.language)
      setPush(ok)
      if (!ok) setTestMsg(t('push.failed'))
    } else {
      await disablePush()
      setPush(false)
    }
    setPushBusy(false)
  }

  useEffect(() => {
    supabase
      .from('notification_prefs')
      .select('disabled_types')
      .maybeSingle()
      .then(({ data }) => setDisabled(data?.disabled_types ?? []))
  }, [])

  async function toggle(type: string) {
    if (!disabled) return
    const next = disabled.includes(type) ? disabled.filter((x) => x !== type) : [...disabled, type]
    setDisabled(next)
    await supabase.from('notification_prefs').upsert({ disabled_types: next, updated_at: new Date().toISOString() })
  }

  const types = [...NOTIF_TYPES, ...(isAdmin ? ADMIN_NOTIF_TYPES : [])]

  return (
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      <section className="card p-0">
        <div className="border-b border-sand-100 p-5">
          <h2 className="font-display text-xl font-semibold">{t('notif.prefsTitle')}</h2>
          <p className="text-sm text-stone-500">{t('notif.prefsHelp')}</p>
        </div>
        <ul className="divide-y divide-sand-100">
          {types.map((type) => {
            const on = !!disabled && !disabled.includes(type)
            return (
              <li key={type} className="flex items-center gap-4 px-5 py-3">
                <div className="flex-1">
                  <div className="text-sm font-medium">{t(`notif.${type}.label`)}</div>
                  <div className="text-xs text-stone-500">{t(`notif.${type}.help`)}</div>
                </div>
                <button
                  type="button"
                  onClick={() => toggle(type)}
                  disabled={!disabled}
                  aria-pressed={on}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-zellige-500' : 'bg-sand-200'}`}
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'start-[22px]' : 'start-0.5'}`} />
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="card h-fit space-y-5">
        <div>
          <h2 className="font-display text-xl font-semibold">{t('notif.deliveryTitle')}</h2>
          <p className="text-sm text-stone-500">{t('notif.deliveryHelp')}</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex-1">
            <div className="text-sm font-medium">{t('notif.sound')}</div>
            <div className="text-xs text-stone-500">{t('notif.soundHelp')}</div>
          </div>
          <button
            type="button"
            aria-pressed={sound}
            onClick={() => {
              localStorage.setItem('notifSound', sound ? 'off' : 'on')
              setSound(!sound)
            }}
            className={`relative h-6 w-11 shrink-0 rounded-full transition ${sound ? 'bg-zellige-500' : 'bg-sand-200'}`}
          >
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${sound ? 'start-[22px]' : 'start-0.5'}`} />
          </button>
        </div>
        <div className="space-y-3 border-t border-sand-100 pt-4">
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <div className="text-sm font-medium">{t('desktop.title')}</div>
              <div className="text-xs text-stone-500">{t('desktop.help')}</div>
            </div>
            <button
              type="button"
              aria-pressed={desktop && permission === 'granted'}
              disabled={permission !== 'granted'}
              onClick={() => {
                localStorage.setItem('notifDesktop', desktop ? 'off' : 'on')
                setDesktop(!desktop)
                togglePush(!desktop)
              }}
              className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40 ${desktop && permission === 'granted' ? 'bg-zellige-500' : 'bg-sand-200'}`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${desktop && permission === 'granted' ? 'start-[22px]' : 'start-0.5'}`} />
            </button>
          </div>
          {permission === 'granted' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="chip bg-zellige-50 text-zellige-700 ring-zellige-50">✓ {t('notif.browserOn')}</span>
              <button
                className="btn-ghost px-3 py-1.5 text-xs"
                onClick={async () => {
                  const ok = await showDesktop(t('desktop.testTitle'), t('desktop.testBody'), '/settings?tab=notifications', `test-${Date.now()}`)
                  setTestMsg(ok ? t('desktop.testSent') : t('desktop.testFailed'))
                }}
              >
                {t('desktop.test')}
              </button>
            </div>
          )}
          {permission === 'granted' && pushSupported() && (
            <div className="space-y-2 rounded-xl border border-sand-200 p-3">
              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <div className="text-sm font-medium">{t('push.title')}</div>
                  <div className="text-xs text-stone-500">{t('push.help')}</div>
                </div>
                <button
                  type="button"
                  aria-pressed={!!push}
                  disabled={push === null || pushBusy}
                  onClick={() => togglePush(!push)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40 ${push ? 'bg-zellige-500' : 'bg-sand-200'}`}
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${push ? 'start-[22px]' : 'start-0.5'}`} />
                </button>
              </div>
              {push && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip bg-zellige-50 text-zellige-700 ring-zellige-50">✓ {t('push.on')}</span>
                  <button
                    className="btn-ghost px-3 py-1.5 text-xs"
                    disabled={pushBusy}
                    onClick={async () => {
                      const { error } = await supabase.rpc('send_test_push')
                      setTestMsg(error ? error.message : t('push.testSent'))
                    }}
                  >
                    {t('push.test')}
                  </button>
                </div>
              )}
            </div>
          )}
          {testMsg && <p className="text-xs text-stone-600">{testMsg}</p>}
          {permission === 'default' && (
            <button
              className="btn-primary"
              onClick={async () => {
                const p = await requestDesktopPermission()
                setPermission(p)
                if (p === 'granted') setPush(await enablePush(i18n.language))
              }}
            >
              {t('desktop.enable')}
            </button>
          )}
          {permission === 'denied' && <p className="text-xs text-amber-700">{t('notif.browserDenied')}</p>}
          {permission === 'unsupported' && <p className="text-xs text-stone-400">{t('notif.browserUnsupported')}</p>}
          <p className="rounded-xl bg-sand-50 p-3 text-xs text-stone-600">{t('desktop.osHint')}</p>
        </div>
      </section>
    </div>
  )
}
