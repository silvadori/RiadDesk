import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useApp } from '../lib/AppContext'

/** Affiche le contenu si le riad est en Pro, sinon une invitation à passer au Pro */
export function ProGate({ feature, children, compact = false }: { feature: string; children: ReactNode; compact?: boolean }) {
  const { isPro, subscription } = useApp()
  const { t } = useTranslation()
  if (isPro) return <>{children}</>
  const pending = subscription?.status === 'pending_payment'
  return (
    <div className={`rounded-2xl border border-dashed border-brand-500/40 bg-gradient-to-br from-brand-50 to-white text-center ${compact ? 'p-5' : 'p-10'}`}>
      <span className="chip bg-ink text-white ring-ink">Pro</span>
      <h3 className={`mt-3 font-display font-semibold ${compact ? 'text-lg' : 'text-2xl'}`}>{t(`pro.${feature}.title`)}</h3>
      <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">{t(`pro.${feature}.text`)}</p>
      <Link to="/settings?tab=subscription" className="btn-brand mt-5">
        {pending ? t('pro.pending') : t('pro.cta')}
      </Link>
    </div>
  )
}
