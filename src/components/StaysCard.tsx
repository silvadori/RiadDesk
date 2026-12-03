import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { todayIso } from '../lib/dates'
import { supabase } from '../lib/supabase'

/** Carte du menu : séjours en cours + arrivées / départs du jour (rafraîchie à chaque changement de page et toutes les 2 min) */
export function StaysCard() {
  const { t } = useTranslation()
  const { property } = useApp()
  const location = useLocation()
  const [stats, setStats] = useState<{ inHouse: number; arrivals: number; departures: number } | null>(null)

  useEffect(() => {
    if (!property) return
    let alive = true
    const load = async () => {
      const today = todayIso()
      const { data } = await supabase
        .from('reservations')
        .select('check_in, check_out')
        .eq('property_id', property.id)
        .in('status', ['confirmed', 'pending'])
        .lte('check_in', today)
        .gte('check_out', today)
      if (!alive) return
      const rows = data ?? []
      setStats({
        inHouse: rows.filter((r) => r.check_in <= today && r.check_out > today).length,
        arrivals: rows.filter((r) => r.check_in === today).length,
        departures: rows.filter((r) => r.check_out === today).length,
      })
    }
    load()
    const id = setInterval(load, 120_000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [property, location.pathname])

  return (
    <Link to="/" className="block rounded-2xl bg-gradient-to-br from-ink to-[oklch(28%_0.03_170)] p-4 text-white shadow-sm transition hover:brightness-110">
      <div className="text-[11px] font-semibold tracking-[0.12em] text-stone-300 uppercase">🛏️ {t('dashboard.inHouse')}</div>
      <div className="mt-1.5 font-display text-3xl leading-none sm:text-[50px] font-semibold tabular-nums">{stats?.inHouse ?? '–'}</div>
      {/* arrivées / départs du jour : chiffres en blanc, bien lisibles */}
      <div className="mt-3 flex items-end gap-4 text-sm text-stone-300">
        <span className="flex items-baseline gap-1.5">
          <span className="font-display text-xl leading-none font-semibold text-white tabular-nums">{stats?.arrivals ?? 0}</span>
          {t('sidebar.arrivals', { count: stats?.arrivals ?? 0 })}
        </span>
        <span className="flex items-baseline gap-1.5">
          <span className="font-display text-xl leading-none font-semibold text-white tabular-nums">{stats?.departures ?? 0}</span>
          {t('sidebar.departures', { count: stats?.departures ?? 0 })}
        </span>
      </div>
      <div className="mt-1 text-xs text-stone-400">{t('sidebar.today')}</div>
    </Link>
  )
}
