import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useInstall } from '../lib/pwa'

/**
 * Invitation à installer RiadDesk sur le téléphone ou l'ordinateur.
 * « sidebar » : bouton discret dans le menu ; « banner » : bandeau en haut des pages sur mobile.
 */
export function InstallApp({ variant }: { variant: 'sidebar' | 'banner' }) {
  const { t } = useTranslation()
  const { canPrompt, iosHint, install } = useInstall()
  const [showIos, setShowIos] = useState(false)
  const [hidden, setHidden] = useState(localStorage.getItem('installBannerHidden') === '1')

  if (!canPrompt && !iosHint) return null
  const click = () => (canPrompt ? install() : setShowIos((v) => !v))

  if (variant === 'sidebar')
    return (
      <div className="space-y-2">
        <button className="btn w-full justify-center border border-ink/15 bg-white py-2 text-sm text-ink hover:bg-sand-100" onClick={click}>
          📲 {t('pwa.install')}
        </button>
        {showIos && <p className="rounded-lg bg-sand-100 p-2 text-xs text-ink-soft">{t('pwa.iosSteps')}</p>}
      </div>
    )

  if (hidden) return null
  return (
    <div className="mb-4 flex items-start gap-3 rounded-2xl bg-ink p-3 text-sand-100 md:hidden print:hidden">
      <img src="/icons/icon-192.png" alt="" className="h-10 w-10 rounded-xl" />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold">{t('pwa.bannerTitle')}</div>
        <div className="text-xs text-sand-200/90">{showIos ? t('pwa.iosSteps') : t('pwa.bannerBody')}</div>
      </div>
      {!showIos && (
        <button className="rounded-lg bg-sand-100 px-3 py-1.5 text-xs font-semibold text-ink" onClick={click}>
          {t('pwa.installShort')}
        </button>
      )}
      <button
        className="px-1 text-lg leading-none text-sand-200/70"
        aria-label="×"
        onClick={() => {
          localStorage.setItem('installBannerHidden', '1')
          setHidden(true)
        }}
      >
        ×
      </button>
    </div>
  )
}
