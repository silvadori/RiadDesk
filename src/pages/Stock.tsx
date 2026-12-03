import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Dialog } from '../components/Modal'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { useApp } from '../lib/AppContext'
import { dateLocale, mad, todayIso } from '../lib/dates'
import { confirmDialog } from '../lib/dialog'
import { whatsappLink } from '../lib/messages'
import {
  qty,
  STOCK_CATEGORIES,
  STOCK_ICON,
  stockImage,
  stockLevel,
  SUGGESTED_STOCK,
  toBuy,
  UNITS,
  type StockCategory,
  type StockItem,
  type StockMovement,
} from '../lib/stock'
import { supabase } from '../lib/supabase'

type Tab = 'stock' | 'shopping' | 'history'

/** Vignette photo de l'article (repli : icône de catégorie) */
function StockThumb({ name, category }: { name: string; category: StockCategory }) {
  const src = stockImage(name)
  if (!src) return <span className="text-lg">{STOCK_ICON[category]}</span>
  return <img src={src} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-sand-200" />
}
const LEVEL_CHIP = {
  out: 'bg-red-50 text-red-700 ring-red-200',
  low: 'bg-amber-50 text-amber-800 ring-amber-200',
  ok: 'bg-zellige-50 text-zellige-700 ring-zellige-500/30',
}

/** Stock et achats */
export function Stock() {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const [params, setParams] = useSearchParams()
  const tab: Tab = (['shopping', 'history'] as Tab[]).includes(params.get('tab') as Tab) ? (params.get('tab') as Tab) : 'stock'
  const [items, setItems] = useState<StockItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [cat, setCat] = useState<StockCategory | 'all'>('all')
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<Partial<StockItem> | null>(null)
  const [moving, setMoving] = useState<{ item: StockItem; kind: StockMovement['kind'] } | null>(null)
  const lang = i18n.language.slice(0, 2)

  const load = useCallback(async () => {
    if (!property) return
    const { data } = await supabase.from('stock_items').select('*').eq('property_id', property.id).eq('active', true).order('category').order('name')
    setItems((data ?? []) as StockItem[])
    setLoaded(true)
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  const low = items.filter((i) => stockLevel(i) !== 'ok' && Number(i.min_quantity) > 0)
  const value = items.reduce((a, i) => a + Number(i.quantity) * Number(i.unit_cost_mad ?? 0), 0)
  const shown = items.filter((i) => (cat === 'all' || i.category === cat) && i.name.toLowerCase().includes(search.trim().toLowerCase()))

  async function addSuggested() {
    if (!property) return
    const existing = new Set(items.map((i) => i.name.toLowerCase()))
    const rows = SUGGESTED_STOCK.map((s) => ({
      property_id: property.id,
      name: s.name[lang] ?? s.name.fr,
      category: s.category,
      unit: s.unit,
      min_quantity: s.min,
      target_quantity: s.target,
    })).filter((r) => !existing.has(r.name.toLowerCase()))
    if (rows.length) await supabase.from('stock_items').insert(rows)
    load()
  }

  /** Consommation rapide d'une unité */
  /** Supprimer un article : il disparaît de la liste, son historique d'achats est conservé */
  async function removeItem(i: StockItem) {
    if (!(await confirmDialog(t('stock.deleteConfirm', { name: i.name }), { danger: true, okLabel: t('common.delete') }))) return
    const { error } = await supabase.from('stock_items').update({ active: false }).eq('id', i.id)
    if (!error) setItems((cur) => cur.filter((x) => x.id !== i.id))
  }

  async function useOne(i: StockItem) {
    if (!property || Number(i.quantity) <= 0) return
    setItems((cur) => cur.map((x) => (x.id === i.id ? { ...x, quantity: Number(x.quantity) - 1 } : x)))
    await supabase.from('stock_movements').insert({ property_id: property.id, item_id: i.id, kind: 'out', quantity: 1 })
    load()
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('stock.title')}
        subtitle={t('stock.subtitle')}
        actions={
          <button className="btn-primary" onClick={() => setEditing({ category: 'linen', unit: 'piece', quantity: 0, min_quantity: 0 })}>
            + {t('stock.addItem')}
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="card">
          <div className="eyebrow">{t('stock.statItems')}</div>
          <div className="mt-1 font-display text-3xl font-semibold text-ink">{items.length}</div>
        </div>
        <div className="card">
          <div className="eyebrow">{t('stock.statLow')}</div>
          <div className={`mt-1 font-display text-3xl font-semibold ${low.length ? 'text-amber-700' : 'text-stone-400'}`}>{low.length}</div>
        </div>
        <div className="card">
          <div className="eyebrow">{t('stock.statOut')}</div>
          <div className={`mt-1 font-display text-3xl font-semibold ${items.some((i) => stockLevel(i) === 'out') ? 'text-red-600' : 'text-stone-400'}`}>
            {items.filter((i) => stockLevel(i) === 'out').length}
          </div>
        </div>
        <div className="card">
          <div className="eyebrow">{t('stock.statValue')}</div>
          <div className="mt-1 font-display text-3xl font-semibold text-ink">{mad(value)}</div>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label={t('stock.title')}>
        {(['stock', 'shopping', 'history'] as Tab[]).map((k) => (
          <button
            key={k}
            onClick={() => setParams(k === 'stock' ? {} : { tab: k })}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className="tab"
          >
            {t(`stock.tab_${k}`)}
            {k === 'shopping' && low.length > 0 && (
              <span className="rounded-full bg-brand-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">{low.length}</span>
            )}
          </button>
        ))}
      </div>

      {tab === 'stock' &&
        (loaded && items.length === 0 ? (
          <div className="card space-y-3 text-center">
            <p className="text-sm text-stone-500">{t('stock.empty')}</p>
            <button className="btn-primary mx-auto" onClick={addSuggested}>
              {t('stock.addSuggested')}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {(['all', ...STOCK_CATEGORIES] as const).map((c) => (
                <button
                  key={c}
                  onClick={() => setCat(c)}
                  className={`rounded-full px-3 py-1.5 text-sm ring-1 ${cat === c ? 'bg-ink text-white ring-ink' : 'bg-white text-ink-soft ring-sand-200'}`}
                >
                  {c === 'all' ? t('stock.all') : `${STOCK_ICON[c]} ${t(`stock.cat_${c}`)}`}
                </button>
              ))}
              <input className="input ms-auto w-56" placeholder={t('stock.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {STOCK_CATEGORIES.filter((c) => shown.some((i) => i.category === c)).map((c) => (
              <section key={c} className="card p-0">
                <h2 className="section-title border-b border-sand-100 px-5 py-3">
                  {STOCK_ICON[c]} {t(`stock.cat_${c}`)}
                </h2>
                <ul className="divide-y divide-sand-100">
                  {shown
                    .filter((i) => i.category === c)
                    .map((i) => {
                      const lv = stockLevel(i)
                      return (
                        <li key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                          <StockThumb name={i.name} category={i.category} />
                          <button className="min-w-40 flex-1 text-start" onClick={() => setEditing(i)}>
                            <div className="font-medium text-ink">{i.name}</div>
                            <div className="text-xs text-stone-500">
                              {t('stock.minShort', { min: qty(i.min_quantity), unit: t(`stock.unit_${i.unit}`) })}
                              {i.unit_cost_mad != null && ` · ${mad(Number(i.unit_cost_mad))} / ${t(`stock.unit_${i.unit}`)}`}
                              {i.supplier && ` · ${i.supplier}`}
                            </div>
                          </button>
                          <span className={`chip ${LEVEL_CHIP[lv]}`}>{t(`stock.level_${lv}`)}</span>
                          <div className="w-24 text-end font-display text-xl font-semibold text-ink">
                            {qty(i.quantity)} <span className="text-xs font-normal text-stone-500">{t(`stock.unit_${i.unit}`)}</span>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              className="btn-ghost px-2.5 py-1.5 text-xs"
                              title={t('stock.useOne')}
                              onClick={() => useOne(i)}
                              disabled={Number(i.quantity) <= 0}
                            >
                              −1
                            </button>
                            <button
                              className="btn bg-zellige-500 px-2.5 py-1.5 text-xs text-white hover:bg-zellige-700"
                              onClick={() => setMoving({ item: i, kind: 'in' })}
                            >
                              + {t('stock.in')}
                            </button>
                            <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setMoving({ item: i, kind: 'out' })}>
                              {t('stock.out')}
                            </button>
                            <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setMoving({ item: i, kind: 'count' })}>
                              {t('stock.count')}
                            </button>
                            <button
                              className="btn-ghost px-2.5 py-1.5 text-xs"
                              title={t('common.edit')}
                              aria-label={t('common.edit')}
                              onClick={() => setEditing(i)}
                            >
                              ✎
                            </button>
                            <button
                              className="btn border border-red-200 bg-white px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50"
                              title={t('common.delete')}
                              aria-label={t('common.delete')}
                              onClick={() => removeItem(i)}
                            >
                              🗑
                            </button>
                          </div>
                        </li>
                      )
                    })}
                </ul>
              </section>
            ))}
          </div>
        ))}

      {tab === 'shopping' && <ShoppingList items={items} onDone={load} />}
      {tab === 'history' && <History items={items} />}

      {editing && <ItemModal initial={editing} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), load())} />}
      {moving && <MoveModal item={moving.item} kind={moving.kind} onClose={() => setMoving(null)} onSaved={() => (setMoving(null), load())} />}
    </div>
  )
}

/** Article : création / modification */
function ItemModal({ initial, onClose, onSaved }: { initial: Partial<StockItem>; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const { property } = useApp()
  const [f, setF] = useState<Partial<StockItem>>(initial)
  const [error, setError] = useState<string | null>(null)
  const num = (v: unknown) => (v === '' || v == null ? null : Number(v))

  async function save() {
    if (!property || !f.name?.trim()) return setError(t('stock.nameRequired'))
    const row = {
      property_id: property.id,
      name: f.name.trim(),
      category: f.category ?? 'other',
      unit: f.unit ?? 'piece',
      min_quantity: num(f.min_quantity) ?? 0,
      target_quantity: num(f.target_quantity),
      unit_cost_mad: num(f.unit_cost_mad),
      supplier: f.supplier?.trim() || null,
    }
    const { error } = f.id
      ? await supabase
          .from('stock_items')
          .update({ ...row, updated_at: new Date().toISOString() })
          .eq('id', f.id)
      : await supabase.from('stock_items').insert({ ...row, quantity: num(f.quantity) ?? 0 })
    if (error) return setError(error.message)
    onSaved()
  }

  async function remove() {
    if (!f.id || !(await confirmDialog(t('stock.deleteConfirm', { name: f.name }), { danger: true, okLabel: t('common.delete') }))) return
    await supabase.from('stock_items').update({ active: false }).eq('id', f.id)
    onSaved()
  }

  const field = (label: string, el: ReactNode) => (
    <div>
      <label className="label">{label}</label>
      {el}
    </div>
  )

  return (
    <Modal title={f.id ? t('stock.editItem') : t('stock.addItem')} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          {field(t('stock.name'), <input className="input" value={f.name ?? ''} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />)}
        </div>
        {field(
          t('stock.category'),
          <select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as StockCategory })}>
            {STOCK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {STOCK_ICON[c]} {t(`stock.cat_${c}`)}
              </option>
            ))}
          </select>,
        )}
        {field(
          t('stock.unit'),
          <select className="input" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value as StockItem['unit'] })}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {t(`stock.unitLong_${u}`)}
              </option>
            ))}
          </select>,
        )}
        {!f.id &&
          field(
            t('stock.currentQty'),
            <input
              type="number"
              min={0}
              className="input"
              value={f.quantity ?? ''}
              onChange={(e) => setF({ ...f, quantity: e.target.value as unknown as number })}
            />,
          )}
        {field(
          t('stock.min'),
          <input
            type="number"
            min={0}
            className="input"
            value={f.min_quantity ?? ''}
            onChange={(e) => setF({ ...f, min_quantity: e.target.value as unknown as number })}
          />,
        )}
        {field(
          t('stock.target'),
          <input
            type="number"
            min={0}
            className="input"
            value={f.target_quantity ?? ''}
            onChange={(e) => setF({ ...f, target_quantity: e.target.value as unknown as number })}
          />,
        )}
        {field(
          t('stock.unitCost'),
          <input
            type="number"
            min={0}
            className="input"
            value={f.unit_cost_mad ?? ''}
            onChange={(e) => setF({ ...f, unit_cost_mad: e.target.value as unknown as number })}
          />,
        )}
        <div className="sm:col-span-2">
          {field(
            t('stock.supplier'),
            <input
              className="input"
              value={f.supplier ?? ''}
              maxLength={120}
              onChange={(e) => setF({ ...f, supplier: e.target.value })}
              placeholder={t('stock.supplierPlaceholder')}
            />,
          )}
        </div>
      </div>
      <p className="text-xs text-stone-500">{t('stock.minHelp')}</p>
      {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <div className="flex items-center justify-between">
        {f.id ? (
          <button className="text-sm text-red-600 hover:underline" onClick={remove}>
            {t('common.delete')}
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn-primary" onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/** Entrée (achat), sortie (consommation) ou inventaire */
function MoveModal({ item, kind, onClose, onSaved }: { item: StockItem; kind: StockMovement['kind']; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const { property } = useApp()
  const [q, setQ] = useState(kind === 'count' ? String(Number(item.quantity)) : '')
  const [cost, setCost] = useState(item.unit_cost_mad != null ? String(Number(item.unit_cost_mad)) : '')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!property || q === '' || Number(q) < 0) return setError(t('stock.qtyRequired'))
    const { error } = await supabase.from('stock_movements').insert({
      property_id: property.id,
      item_id: item.id,
      kind,
      quantity: Number(q),
      unit_cost_mad: kind === 'in' && cost !== '' ? Number(cost) : null,
      note: note.trim() || null,
    })
    if (error) return setError(error.message)
    onSaved()
  }

  const after = kind === 'in' ? Number(item.quantity) + Number(q || 0) : kind === 'out' ? Math.max(0, Number(item.quantity) - Number(q || 0)) : Number(q || 0)
  return (
    <Modal title={`${t(`stock.moveTitle_${kind}`)} · ${item.name}`} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">{kind === 'count' ? t('stock.counted') : t('stock.quantity')}</label>
          <input type="number" min={0} autoFocus className="input" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {kind === 'in' && (
          <div>
            <label className="label">{t('stock.unitCost')}</label>
            <input type="number" min={0} className="input" value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
        )}
        <div className="sm:col-span-2">
          <label className="label">{t('stock.note')}</label>
          <input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <p className="text-sm text-stone-600">{t('stock.afterMove', { before: qty(item.quantity), after: qty(after), unit: t(`stock.unit_${item.unit}`) })}</p>
      {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn-primary" onClick={save}>
          {t('common.save')}
        </button>
      </div>
    </Modal>
  )
}

/** Liste de courses : articles sous le seuil, partage et enregistrement de l'achat */
function ShoppingList({ items, onDone }: { items: StockItem[]; onDone: () => void }) {
  const { t } = useTranslation()
  const { property, can } = useApp()
  const list = useMemo(() => items.filter((i) => Number(i.min_quantity) > 0 && stockLevel(i) !== 'ok'), [items])
  const [lines, setLines] = useState<Record<string, { on: boolean; q: string; cost: string }>>({})
  const [toCash, setToCash] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    setLines(
      Object.fromEntries(list.map((i) => [i.id, { on: true, q: String(toBuy(i)), cost: i.unit_cost_mad != null ? String(Number(i.unit_cost_mad)) : '' }])),
    )
  }, [list])

  const chosen = list.filter((i) => lines[i.id]?.on && Number(lines[i.id]?.q) > 0)
  const total = chosen.reduce((a, i) => a + Number(lines[i.id].q) * Number(lines[i.id].cost || 0), 0)
  const text = `${t('stock.shareTitle', { property: property?.name })}\n${chosen.map((i) => `• ${i.name} : ${lines[i.id].q} ${t(`stock.unit_${i.unit}`)}`).join('\n')}`

  async function record() {
    if (!property || !chosen.length) return
    setBusy(true)
    let cashId: string | null = null
    if (toCash && can('cash') && total > 0) {
      const { data, error } = await supabase
        .from('cash_movements')
        .insert({
          property_id: property.id,
          occurred_on: todayIso(),
          kind: 'expense',
          method: 'cash',
          amount_mad: total,
          label: t('stock.cashLabel', { count: chosen.length }),
          category: chosen.every((i) => i.category === 'breakfast' || i.category === 'kitchen') ? 'groceries' : 'supplies',
          doc_type: 'none',
        })
        .select('id')
        .single()
      if (error) {
        setBusy(false)
        return setMsg(error.message)
      }
      cashId = data.id
    }
    const { error } = await supabase.from('stock_movements').insert(
      chosen.map((i) => ({
        property_id: property.id,
        item_id: i.id,
        kind: 'in',
        quantity: Number(lines[i.id].q),
        unit_cost_mad: lines[i.id].cost === '' ? null : Number(lines[i.id].cost),
        note: t('stock.purchaseNote'),
        cash_movement_id: cashId,
      })),
    )
    setBusy(false)
    if (error) return setMsg(error.message)
    setMsg(t('stock.purchased', { count: chosen.length }))
    onDone()
  }

  if (!list.length)
    return (
      <div className="space-y-3">
        {msg && <p className="rounded-xl bg-zellige-50 px-4 py-2.5 text-sm text-zellige-700">✓ {msg}</p>}
        <p className="card text-center text-sm text-zellige-700">✓ {t('stock.nothingToBuy')}</p>
      </div>
    )

  return (
    <div className="space-y-4">
      {msg && <p className="rounded-xl bg-zellige-50 px-4 py-2.5 text-sm text-zellige-700">{msg}</p>}
      <section className="card p-0">
        <ul className="divide-y divide-sand-100">
          {list.map((i) => {
            const l = lines[i.id] ?? { on: true, q: '', cost: '' }
            const set = (p: Partial<typeof l>) => setLines((cur) => ({ ...cur, [i.id]: { ...l, ...p } }))
            return (
              <li key={i.id} className={`flex flex-wrap items-center gap-3 px-5 py-2.5 ${l.on ? '' : 'opacity-50'}`}>
                <input type="checkbox" checked={l.on} onChange={(e) => set({ on: e.target.checked })} />
                <StockThumb name={i.name} category={i.category} />
                <div className="min-w-40 flex-1">
                  <div className="font-medium text-ink">{i.name}</div>
                  <div className="text-xs text-stone-500">
                    {t('stock.leftOf', { qty: qty(i.quantity), min: qty(i.min_quantity), unit: t(`stock.unit_${i.unit}`) })}
                    {i.supplier && ` · ${i.supplier}`}
                  </div>
                </div>
                <label className="flex items-center gap-1.5 text-xs text-stone-500">
                  {t('stock.toBuy')}
                  <input type="number" min={0} className="input w-20 py-1.5" value={l.q} onChange={(e) => set({ q: e.target.value })} />
                  {t(`stock.unit_${i.unit}`)}
                </label>
                <label className="flex items-center gap-1.5 text-xs text-stone-500">
                  {t('stock.priceShort')}
                  <input type="number" min={0} className="input w-24 py-1.5" value={l.cost} onChange={(e) => set({ cost: e.target.value })} />
                  MAD
                </label>
              </li>
            )
          })}
        </ul>
      </section>
      <div className="card flex flex-wrap items-center gap-3">
        <div className="me-auto">
          <div className="eyebrow">{t('stock.estimated')}</div>
          <div className="font-display text-2xl font-semibold text-ink">{mad(total)}</div>
        </div>
        <a className="btn border border-[#25D366] px-3 py-2 text-sm text-[#128C7E]" href={whatsappLink(null, text)} target="_blank" rel="noreferrer">
          💬 {t('stock.share')}
        </a>
        {can('cash') && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={toCash} onChange={(e) => setToCash(e.target.checked)} />
            {t('stock.toCash')}
          </label>
        )}
        <button className="btn-primary" disabled={busy || !chosen.length} onClick={record}>
          {busy ? '…' : `✓ ${t('stock.recordPurchase')}`}
        </button>
      </div>
    </div>
  )
}

/** Historique des mouvements */
function History({ items }: { items: StockItem[] }) {
  const { t, i18n } = useTranslation()
  const { property } = useApp()
  const [rows, setRows] = useState<StockMovement[]>([])
  const locale = dateLocale(i18n.language)

  useEffect(() => {
    if (!property) return
    supabase
      .from('stock_movements')
      .select('*')
      .eq('property_id', property.id)
      .order('created_at', { ascending: false })
      .limit(150)
      .then(({ data }) => setRows((data ?? []) as StockMovement[]))
  }, [property])

  if (!rows.length) return <p className="card text-center text-sm text-stone-400">{t('stock.noHistory')}</p>
  return (
    <section className="card p-0">
      <ul className="divide-y divide-sand-100">
        {rows.map((m) => {
          const it = items.find((i) => i.id === m.item_id)
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-2 text-sm">
              <span className="w-28 text-xs text-stone-500">{format(parseISO(m.created_at), 'd MMM HH:mm', { locale })}</span>
              <span
                className={`chip ${m.kind === 'in' ? 'bg-zellige-50 text-zellige-700 ring-zellige-500/30' : m.kind === 'out' ? 'bg-sand-100 text-stone-600 ring-sand-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}
              >
                {t(`stock.kind_${m.kind}`)}
              </span>
              <span className="flex-1 font-medium text-ink">{it?.name ?? '—'}</span>
              <span className="font-semibold text-ink">
                {m.kind === 'in' ? '+' : m.kind === 'out' ? '−' : '='}
                {qty(m.quantity)} {it ? t(`stock.unit_${it.unit}`) : ''}
              </span>
              {m.unit_cost_mad != null && <span className="text-xs text-stone-500">{mad(Number(m.unit_cost_mad) * Number(m.quantity))}</span>}
              {m.note && <span className="w-full ps-28 text-xs text-stone-500">{m.note}</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog onClose={onClose} labelledBy="stock-modal-title" className="max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <h2 id="stock-modal-title" className="section-title">{title}</h2>
          <button className="text-2xl leading-none text-stone-400 hover:text-ink" onClick={onClose} aria-label="×">
            ×
          </button>
        </div>
        {children}
    </Dialog>
  )
}
