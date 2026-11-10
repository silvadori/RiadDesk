import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { qty, STOCK_ICON, stockLevel, type StockItem } from '../lib/stock'
import { supabase } from '../lib/supabase'

/** Tableau de bord : articles sous le seuil d'alerte (rien si tout va bien) */
export function StockAlert() {
  const { t } = useTranslation()
  const { property } = useApp()
  const [low, setLow] = useState<StockItem[]>([])

  useEffect(() => {
    if (!property) return
    supabase
      .from('stock_items')
      .select('*')
      .eq('property_id', property.id)
      .eq('active', true)
      .gt('min_quantity', 0)
      .then(({ data }) => setLow(((data ?? []) as StockItem[]).filter((i) => stockLevel(i) !== 'ok').sort((a, b) => Number(a.quantity) - Number(b.quantity))))
  }, [property])

  if (!low.length) return null
  return (
    <section className="card flex flex-wrap items-center gap-3">
      <div className="section-title">📦 {t('stock.alertTitle')}</div>
      <div className="flex flex-1 flex-wrap gap-1.5">
        {low.slice(0, 6).map((i) => (
          <span key={i.id} className={`chip ${stockLevel(i) === 'out' ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}>
            {STOCK_ICON[i.category]} {i.name} · {qty(i.quantity)} {t(`stock.unit_${i.unit}`)}
          </span>
        ))}
        {low.length > 6 && <span className="text-xs text-stone-500">{t('stock.alertMore', { count: low.length - 6 })}</span>}
      </div>
      <Link to="/stock?tab=shopping" className="text-xs font-medium text-brand-600 hover:underline">
        {t('stock.alertSee')} →
      </Link>
    </section>
  )
}
