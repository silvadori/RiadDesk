import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'

/** État de la connexion Booking.com / Expedia, affiché en bas du menu */
export function OtaStatus() {
  const { t } = useTranslation()
  const { isPro, rooms } = useApp()
  const [feeds, setFeeds] = useState<number | null>(null)

  useEffect(() => {
    if (!rooms.length) return setFeeds(0)
    supabase
      .from('ical_feeds')
      .select('id', { count: 'exact', head: true })
      .in('room_id', rooms.map((r) => r.id))
      .then(({ count }) => setFeeds(count ?? 0))
  }, [rooms])

  const state = !isPro ? 'locked' : !feeds ? 'todo' : 'pending'
  const style = {
    locked: 'border-brand-500 bg-brand-50 text-brand-700',
    todo: 'border-amber-500 bg-amber-50 text-amber-800',
    pending: 'border-slate-600 bg-slate-100 text-slate-700',
  }[state]
  const icon = { locked: '🔒', todo: '⚠️', pending: '⏳' }[state]

  return (
    <div>
      <div className="eyebrow mb-2 px-1">{t('ota.title')}</div>
      <Link to={state === 'locked' ? '/settings?tab=subscription' : '/rooms'} className={`block rounded-xl border-s-4 px-3 py-2.5 transition hover:brightness-95 ${style}`}>
        <div className="text-[11px] font-semibold tracking-wider uppercase">
          {icon} {t(`ota.${state}`)}
        </div>
        <div className="mt-0.5 text-xs text-stone-700">{t(`ota.${state}Text`, { count: feeds ?? 0 })}</div>
      </Link>
    </div>
  )
}
