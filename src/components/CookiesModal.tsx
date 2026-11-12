import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Modal } from './Modal'

/** RiadDesk n'utilise aucun cookie publicitaire ni outil de suivi : seulement le stockage nécessaire au fonctionnement */
export function CookiesModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const items = ['session', 'language', 'preferences'] as const
  const PREF_KEYS = ['hideChecklist', 'wantedPlan', 'wantedBilling', 'propertyId', 'hkName', 'hkSupervisor']

  return (
    <Modal title={t('cookies.title')} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="text-stone-600">
          {t('cookies.intro')}{' '}
          <Link to="/confidentialite" target="_blank" className="text-brand-600 underline">
            {t('legal.privacy')}
          </Link>
        </p>
        <ul className="divide-y divide-sand-100 rounded-xl border border-sand-200">
          {items.map((k) => (
            <li key={k} className="flex items-start gap-3 px-4 py-3">
              <div className="flex-1">
                <div className="font-medium">{t(`cookies.${k}`)}</div>
                <div className="text-xs text-stone-500">{t(`cookies.${k}Help`)}</div>
              </div>
              <span className="chip bg-zellige-50 text-zellige-700 ring-zellige-50">{t('cookies.required')}</span>
            </li>
          ))}
          <li className="flex items-start gap-3 px-4 py-3 text-stone-400">
            <div className="flex-1">
              <div className="font-medium">{t('cookies.tracking')}</div>
              <div className="text-xs">{t('cookies.trackingHelp')}</div>
            </div>
            <span className="chip bg-stone-100 text-stone-500 ring-stone-200">{t('cookies.none')}</span>
          </li>
        </ul>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn-ghost"
            onClick={() => {
              PREF_KEYS.forEach((k) => localStorage.removeItem(k))
              onClose()
            }}
          >
            {t('cookies.reset')}
          </button>
          <button className="btn-primary ms-auto" onClick={onClose}>
            {t('cookies.ok')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
