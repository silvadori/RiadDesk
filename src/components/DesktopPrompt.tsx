import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { desktopPermission, enablePush, requestDesktopPermission, showDesktop } from '../lib/desktopNotify'

/** Bandeau en haut de l'app : propose d'afficher les notifications sur le bureau */
export function DesktopPrompt() {
  const { t, i18n } = useTranslation()
  const [perm, setPerm] = useState(desktopPermission())
  const [dismissed, setDismissed] = useState(localStorage.getItem('desktopPromptDismissed') === '1')
  if (perm !== 'default' || dismissed) return null

  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-brand-500/30 bg-brand-50 px-4 py-3 text-sm">
      <span className="text-lg">🔔</span>
      <span className="min-w-48 flex-1">
        <span className="font-medium">{t('desktop.promptTitle')}</span>
        <span className="block text-xs text-stone-600">{t('desktop.promptText')}</span>
      </span>
      <button
        className="btn-brand px-4 py-2"
        onClick={async () => {
          const p = await requestDesktopPermission()
          setPerm(p)
          if (p === 'granted') {
            showDesktop(t('desktop.welcomeTitle'), t('desktop.welcomeBody'), '/', 'welcome')
            enablePush(i18n.language)
          }
        }}
      >
        {t('desktop.enable')}
      </button>
      <button
        className="text-xs text-stone-500 hover:text-ink"
        onClick={() => {
          localStorage.setItem('desktopPromptDismissed', '1')
          setDismissed(true)
        }}
      >
        {t('desktop.later')}
      </button>
    </div>
  )
}
