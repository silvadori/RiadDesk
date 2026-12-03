// Page /demo : connexion automatique au compte démo public (riad fictif rempli).
// Les identifiants sont publics par conception : compte de démonstration sans données réelles.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

const DEMO_EMAIL = 'demo@riadivo.app'
const DEMO_PASSWORD = 'RiadivoDemo2026!'

export function Demo() {
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data: session } = await supabase.auth.getSession()
      if (session.session?.user.email !== DEMO_EMAIL) {
        if (session.session) await supabase.auth.signOut()
        const { error: err } = await supabase.auth.signInWithPassword({
          email: DEMO_EMAIL,
          password: DEMO_PASSWORD,
        })
        if (err) {
          if (!cancelled) setError('La démo est momentanément indisponible. Réessayez dans un instant.')
          return
        }
      }
      if (!cancelled) navigate('/', { replace: true })
    })()
    return () => {
      cancelled = true
    }
  }, [navigate])

  return (
    <div className="flex min-h-screen items-center justify-center bg-sand-100 px-5">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 text-center shadow-sm">
        <p className="font-display text-2xl text-ink">Riadivo</p>
        {error ? (
          <p className="mt-4 text-sm text-red-600">{error}</p>
        ) : (
          <p className="mt-4 text-sm text-stone-500">Ouverture de la démo…</p>
        )}
      </div>
    </div>
  )
}
