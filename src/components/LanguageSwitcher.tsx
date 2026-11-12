import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LANGS, type Lang } from '../lib/types'

/** Drapeaux dessinés (les émojis de drapeaux ne s'affichent pas sous Windows) */
function Flag({ lang, className = 'h-3.5 w-5' }: { lang: Lang; className?: string }) {
  if (lang === 'fr')
    return (
      <svg viewBox="0 0 3 2" className={`${className} shrink-0 rounded-[2px] ring-1 ring-black/10`} aria-hidden>
        <rect width="1" height="2" fill="#002654" />
        <rect x="1" width="1" height="2" fill="#fff" />
        <rect x="2" width="1" height="2" fill="#ce1126" />
      </svg>
    )
  if (lang === 'en')
    return (
      <svg viewBox="0 0 60 30" className={`${className} shrink-0 rounded-[2px] ring-1 ring-black/10`} preserveAspectRatio="none" aria-hidden>
        <rect width="60" height="30" fill="#012169" />
        <path d="M0 0l60 30M60 0L0 30" stroke="#fff" strokeWidth="6" />
        <path d="M0 0l60 30M60 0L0 30" stroke="#c8102e" strokeWidth="2.5" />
        <path d="M30 0v30M0 15h60" stroke="#fff" strokeWidth="10" />
        <path d="M30 0v30M0 15h60" stroke="#c8102e" strokeWidth="6" />
      </svg>
    )
  // arabe : drapeau du Maroc
  return (
    <svg viewBox="0 0 30 20" className={`${className} shrink-0 rounded-[2px] ring-1 ring-black/10`} aria-hidden>
      <rect width="30" height="20" fill="#c1272d" />
      <path d="M15 4.8L18.06 14.21L10.05 8.39H19.95L11.94 14.21Z" fill="none" stroke="#006233" strokeWidth="1" strokeLinejoin="miter" />
    </svg>
  )
}

/** Choix de la langue, avec drapeaux */
export function LanguageSwitcher() {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const current = (LANGS.includes(i18n.language.slice(0, 2) as Lang) ? i18n.language.slice(0, 2) : 'fr') as Lang

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <div ref={ref} className="relative inline-block text-start">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t(`lang.${current}`)}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-ink hover:border-stone-400"
      >
        <Flag lang={current} />
        <span>{t(`lang.${current}`)}</span>
        <svg viewBox="0 0 24 24" className={`h-3 w-3 text-stone-500 transition ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul role="listbox" className="absolute end-0 z-50 mt-1 min-w-full overflow-hidden rounded-lg border border-stone-200 bg-white py-1 shadow-lg">
          {LANGS.map((l) => (
            <li key={l}>
              <button
                type="button"
                role="option"
                aria-selected={l === current}
                onClick={() => {
                  i18n.changeLanguage(l)
                  setOpen(false)
                }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-xs whitespace-nowrap hover:bg-sand-100 ${l === current ? 'font-semibold text-ink' : 'text-ink-soft'}`}
              >
                <Flag lang={l} />
                {t(`lang.${l}`)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
