import { useEffect, useState, type ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo, Wordmark } from '../components/Layout'
import { JOB_ICON, type Job } from '../lib/access'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'

interface Info {
  property: string
  city: string | null
  job: Job
  email: string
  full_name: string | null
  expired: boolean
  accepted: boolean
}

/** Invitation d'un collaborateur : connexion ou création du compte, puis accès au riad */
export function Invitation() {
  const { token = '' } = useParams()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { session, authLoading } = useApp()
  const [info, setInfo] = useState<Info | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.rpc('invite_info', { p_token: token }).then(({ data }) => setInfo((data as Info | null) ?? null))
  }, [token])

  // après connexion / inscription, l'application revient ici
  const remember = () => {
    localStorage.setItem('pendingInvite', token)
    if (info?.email) localStorage.setItem('pendingInviteEmail', info.email)
  }

  async function accept() {
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('accept_invite', { p_token: token })
    setBusy(false)
    if (error) {
      const m = error.message
      return setError(
        m.includes('wrong account') ? t('invite.wrongAccount', { email: info?.email, current: session?.user.email }) : m.includes('expired') ? t('invite.expired') : m.includes('already used') ? t('invite.used') : m.includes('already owner') ? t('invite.alreadyOwner') : m,
      )
    }
    localStorage.removeItem('pendingInvite')
    localStorage.removeItem('pendingInviteEmail')
    localStorage.setItem('propertyId', data as string)
    // rechargement complet : riads, rôle et menu du collaborateur
    window.location.href = '/'
  }

  const box = (children: ReactNode) => (
    <div className="flex min-h-screen flex-col bg-sand-100">
      <header className="flex items-center gap-3 px-5 py-4">
        <Logo className="h-9 w-9" />
        <Wordmark className="text-lg" />
        <div className="ms-auto">
          <LanguageSwitcher />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-md space-y-5 rounded-2xl bg-white p-7 text-center shadow-sm ring-1 ring-sand-200/70">{children}</div>
      </main>
    </div>
  )

  if (info === undefined || authLoading) return <div className="flex min-h-screen items-center justify-center text-stone-400">{t('common.loading')}</div>
  if (info === null) return box(<p className="text-stone-600">{t('invite.notFound')}</p>)

  return box(
    <>
      <div className="text-5xl">{JOB_ICON[info.job]}</div>
      <div>
        <h1 className="font-display text-2xl font-semibold text-ink">
          {info.full_name ? t('invite.helloName', { name: info.full_name.split(' ')[0] }) : t('invite.hello')}
        </h1>
        <p className="mt-2 text-[15px] text-ink-soft">
          <Trans i18nKey="invite.body" values={{ property: info.property, job: t(`team.job_${info.job}`) }} components={{ b: <strong className="font-semibold text-ink" /> }} />
        </p>
        <p className="mt-1 text-xs text-stone-500" dir="ltr">
          {info.email}
        </p>
      </div>

      {info.expired || info.accepted ? (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{info.accepted ? t('invite.used') : t('invite.expired')}</p>
      ) : session ? (
        <div className="space-y-3">
          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <button className="btn-primary w-full py-3 text-base" disabled={busy} onClick={accept}>
            {busy ? '…' : t('invite.join', { property: info.property })}
          </button>
          <p className="text-xs text-stone-500">{t('invite.signedInAs', { email: session.user.email })}</p>
          {error && error.includes(info.email) && (
            <button
              className="text-sm text-stone-600 underline"
              onClick={async () => {
                remember()
                await supabase.auth.signOut()
                navigate('/login')
              }}
            >
              {t('invite.switchAccount')}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <button
            className="btn-primary w-full py-3 text-base"
            onClick={() => {
              remember()
              navigate('/signup')
            }}
          >
            {t('invite.createAccount')}
          </button>
          <button
            className="btn-ghost w-full"
            onClick={() => {
              remember()
              navigate('/login')
            }}
          >
            {t('invite.haveAccount')}
          </button>
          <p className="pt-1 text-xs text-stone-500">{t('invite.useEmail', { email: info.email })}</p>
        </div>
      )}
    </>,
  )
}
