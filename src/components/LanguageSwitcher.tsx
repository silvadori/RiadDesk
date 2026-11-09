import { useTranslation } from 'react-i18next'
import { LANGS } from '../lib/types'

export function LanguageSwitcher() {
  const { t, i18n } = useTranslation()
  return (
    <select
      className="rounded-md border border-stone-300 bg-white px-2 py-1 text-xs"
      value={i18n.language}
      onChange={(e) => i18n.changeLanguage(e.target.value)}
    >
      {LANGS.map((l) => (
        <option key={l} value={l}>
          {t(`lang.${l}`)}
        </option>
      ))}
    </select>
  )
}
