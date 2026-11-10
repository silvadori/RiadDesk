/** Application installable (PWA) : service worker, invitation d'installation du navigateur, cas de l'iPhone */
import { useEffect, useState } from 'react'

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

if (typeof window !== 'undefined') {
  // l'événement arrive tôt : on le garde pour le bouton « Installer »
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as InstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    localStorage.setItem('pwaInstalled', '1')
    notify()
  })
  // service worker : mode hors ligne + notifications
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
  }
}

/** Ouverte depuis l'icône de l'écran d'accueil */
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/** iPhone / iPad dans Safari : pas d'invitation automatique, ajout manuel à l'écran d'accueil */
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export function useInstall() {
  const [, force] = useState(0)
  useEffect(() => {
    const l = () => force((n) => n + 1)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])
  const standalone = isStandalone()
  return {
    /** Le navigateur propose l'installation (Chrome, Edge, Android) */
    canPrompt: !!deferred && !standalone,
    /** iPhone : afficher la marche à suivre */
    iosHint: isIos() && !standalone,
    installed: standalone || localStorage.getItem('pwaInstalled') === '1',
    async install() {
      if (!deferred) return false
      await deferred.prompt()
      const { outcome } = await deferred.userChoice
      deferred = null
      notify()
      return outcome === 'accepted'
    },
  }
}
