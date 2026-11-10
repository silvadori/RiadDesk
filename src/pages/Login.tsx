import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo, Wordmark } from '../components/Layout'
import { supabase } from '../lib/supabase'

export function Login({ initialMode = 'signIn' }: { initialMode?: 'signIn' | 'signUp' }) {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const [mode, setMode] = useState<'signIn' | 'signUp'>(initialMode)
  const plan = params.get('plan')

  // pack choisi sur la landing page : appliqué après la création du riad
  useEffect(() => {
    if (plan === 'pro' || plan === 'free') localStorage.setItem('wantedPlan', plan)
    const billing = params.get('billing')
    if (billing === 'monthly' || billing === 'yearly') localStorage.setItem('wantedBilling', billing)
  }, [plan, params])
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  // invitation d'un collaborateur : e-mail prérempli
  const [email, setEmail] = useState(localStorage.getItem('pendingInviteEmail') ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setInfo(null)
    if (mode === 'signIn') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setError(error.message)
    } else {
      const first = firstName.trim()
      const last = lastName.trim()
      // prénom et nom : profil du compte, puis gérant du riad à sa création
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { first_name: first, last_name: last, full_name: `${first} ${last}`.trim() } },
      })
      if (error) setError(error.message)
      else if (!data.session) setInfo(t('auth.checkEmail'))
    }
    setBusy(false)
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-50 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <Link to="/" className="mx-auto mb-3 inline-block">
            <Logo className="h-12 w-12" />
          </Link>
          <Wordmark className="block text-3xl" />
          {plan === 'pro' && <div className="mt-2 inline-block rounded-full bg-ink px-3 py-1 text-xs font-semibold text-white">Pack Pro</div>}
          <div className="mt-1 text-sm text-stone-600">{t('app.tagline')}</div>
        </div>
        <form onSubmit={submit} className="card space-y-4">
          <h1 className="text-lg font-semibold">{t(mode === 'signIn' ? 'auth.signIn' : 'auth.signUp')}</h1>
          {mode === 'signUp' && (
            <p className="flex gap-2 rounded-xl bg-brand-50 px-3 py-2.5 text-sm text-brand-700">
              <span className="font-semibold">{t('trial.badge')} ·</span>
              {t('trial.signupNote')}
            </p>
          )}
          {mode === 'signUp' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">{t('auth.firstName')}</label>
                <input className="input" required maxLength={80} autoComplete="given-name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
              </div>
              <div>
                <label className="label">{t('auth.lastName')}</label>
                <input className="input" required maxLength={80} autoComplete="family-name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
            </div>
          )}
          <div>
            <label className="label">{t('auth.email')}</label>
            <input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label className="label">{t('auth.password')}</label>
            <input className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          {info && <p className="text-sm text-emerald-700">{info}</p>}
          <button className="btn-primary w-full" disabled={busy}>
            {t(mode === 'signIn' ? 'auth.signIn' : 'auth.signUp')}
          </button>
          <button
            type="button"
            className="w-full text-center text-xs text-stone-500 hover:underline"
            onClick={() => setMode(mode === 'signIn' ? 'signUp' : 'signIn')}
          >
            {t(mode === 'signIn' ? 'auth.switchToSignUp' : 'auth.switchToSignIn')}
          </button>
        </form>
        <div className="mt-4 text-center">
          <LanguageSwitcher />
        </div>
      </div>
    </div>
  )
}
