import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ProGate } from '../components/ProGate'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import { SOURCES, type BookingSource, type IcalFeed, type Room, type RoomCategory } from '../lib/types'
import { confirmDialog } from '../lib/dialog'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined

function exportUrl(room: Room) {
  return `${SUPABASE_URL}/functions/v1/ical-export?token=${room.ical_export_token}`
}

export function Rooms() {
  const { t } = useTranslation()
  const { property, rooms, reloadRooms, categories, reloadCategories } = useApp()
  const [feeds, setFeeds] = useState<IcalFeed[]>([])
  const [name, setName] = useState('')
  const [capacity, setCapacity] = useState(2)
  const [price, setPrice] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const loadFeeds = useCallback(async () => {
    if (!rooms.length) return setFeeds([])
    const { data } = await supabase.from('ical_feeds').select('*').in('room_id', rooms.map((r) => r.id))
    setFeeds(data ?? [])
  }, [rooms])

  useEffect(() => {
    loadFeeds()
  }, [loadFeeds])

  async function addRoom(e: FormEvent) {
    e.preventDefault()
    if (!property) return
    const { error } = await supabase
      .from('rooms')
      .insert({ property_id: property.id, name, capacity, base_price_mad: price, position: rooms.length })
    if (error) return setError(error.message.includes('free plan room limit') ? t('pro.roomLimit') : error.message)
    setName('')
    setError(null)
    reloadRooms()
  }

  async function deleteRoom(room: Room) {
    if (!(await confirmDialog(`${room.name} — ${t('common.confirmDelete')}`, { danger: true, okLabel: t('common.delete') }))) return
    const { error } = await supabase.from('rooms').delete().eq('id', room.id)
    if (error) return setError(error.message)
    reloadRooms()
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t('nav.rooms')}</h1>

      <form onSubmit={addRoom} className="card grid grid-cols-1 items-end gap-3 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label className="label">{t('rooms.name')}</label>
          <input className="input" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Suite Majorelle" />
        </div>
        <div>
          <label className="label">{t('rooms.capacity')}</label>
          <input className="input" type="number" min={1} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
        </div>
        <div>
          <label className="label">{t('rooms.price')}</label>
          <input className="input" type="number" min={0} value={price} onChange={(e) => setPrice(Number(e.target.value))} />
        </div>
        <button className="btn-primary sm:col-span-4 sm:justify-self-start">+ {t('common.add')}</button>
        {error && (
          <p className="text-sm text-red-600 sm:col-span-4">
            {error}{' '}
            {error === t('pro.roomLimit') && (
              <Link to="/settings?tab=subscription" className="font-medium underline">
                {t('pro.cta')}
              </Link>
            )}
          </p>
        )}
      </form>

      <ProGate feature="channels" compact>
        <p className="rounded-lg bg-amber-50 px-4 py-2 text-xs text-amber-800">{t('rooms.syncNote')}</p>
      </ProGate>

      <CategoriesCard
        categories={categories}
        rooms={rooms}
        onChanged={() => {
          reloadCategories()
          reloadRooms()
        }}
        onError={setError}
      />

      <div className="space-y-4">
        {rooms.map((room) => (
          <RoomCard
            key={room.id}
            room={room}
            categories={categories}
            feeds={feeds.filter((f) => f.room_id === room.id)}
            onFeedsChanged={loadFeeds}
            onDelete={() => deleteRoom(room)}
            onCategoryChanged={reloadRooms}
          />
        ))}
      </div>
    </div>
  )
}

/**
 * Catégories de chambres : pour les riads qui vendent des catégories
 * (ex. « Suite ») plutôt que des chambres nommées. Sans catégorie, rien ne
 * change : chaque chambre reste vendue individuellement.
 */
function CategoriesCard({
  categories,
  rooms,
  onChanged,
  onError,
}: {
  categories: RoomCategory[]
  rooms: Room[]
  onChanged: () => void
  onError: (e: string | null) => void
}) {
  const { t } = useTranslation()
  const { property } = useApp()
  const [name, setName] = useState('')
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  async function addCategory(e: FormEvent) {
    e.preventDefault()
    if (!property || !name.trim()) return
    const { error } = await supabase
      .from('room_categories')
      .insert({ property_id: property.id, name: name.trim(), position: categories.length })
    if (error) return onError(error.message)
    setName('')
    onError(null)
    onChanged()
  }

  async function renameCategory(cat: RoomCategory) {
    const next = (drafts[cat.id] ?? '').trim()
    if (!next || next === cat.name) return
    const { error } = await supabase.from('room_categories').update({ name: next }).eq('id', cat.id)
    if (error) return onError(error.message)
    onError(null)
    onChanged()
  }

  async function deleteCategory(cat: RoomCategory) {
    if (!(await confirmDialog(`${cat.name} — ${t('common.confirmDelete')}`, { danger: true, okLabel: t('common.delete') }))) return
    const { error } = await supabase.from('room_categories').delete().eq('id', cat.id)
    if (error) return onError(error.message)
    onError(null)
    onChanged()
  }

  return (
    <div className="card space-y-3">
      <div>
        <div className="font-semibold">{t('rooms.categories')}</div>
        <p className="mt-0.5 text-xs text-stone-500">{t('rooms.categoriesHelp')}</p>
      </div>
      {categories.length > 0 && (
        <ul className="space-y-2">
          {categories.map((cat) => (
            <li key={cat.id} className="flex items-center gap-2">
              <input
                className="input flex-1"
                value={drafts[cat.id] ?? cat.name}
                onChange={(e) => setDrafts((d) => ({ ...d, [cat.id]: e.target.value }))}
                onBlur={() => renameCategory(cat)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), renameCategory(cat))}
                aria-label={t('rooms.categoryName')}
              />
              <span className="shrink-0 text-xs text-stone-500">
                {t('rooms.categoryRooms', { count: rooms.filter((r) => r.category_id === cat.id).length })}
              </span>
              <button className="shrink-0 text-xs text-red-600 hover:underline" onClick={() => deleteCategory(cat)}>
                {t('common.delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={addCategory} className="flex gap-2">
        <input
          className="input flex-1"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('rooms.categoryPlaceholder')}
          aria-label={t('rooms.categoryName')}
        />
        <button className="btn-ghost shrink-0">+ {t('rooms.addCategory')}</button>
      </form>
    </div>
  )
}

function RoomCard({
  room,
  categories,
  feeds,
  onFeedsChanged,
  onDelete,
  onCategoryChanged,
}: {
  room: Room
  categories: RoomCategory[]
  feeds: IcalFeed[]
  onFeedsChanged: () => void
  onDelete: () => void
  onCategoryChanged: () => void
}) {
  const { t } = useTranslation()
  const { isPro } = useApp()
  const [source, setSource] = useState<BookingSource>('booking')
  const [url, setUrl] = useState('')
  const [copied, setCopied] = useState(false)

  async function addFeed(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('ical_feeds').insert({ room_id: room.id, source, url })
    if (!error) {
      setUrl('')
      onFeedsChanged()
    } else alert(error.message)
  }

  async function removeFeed(id: string) {
    await supabase.from('ical_feeds').delete().eq('id', id)
    onFeedsChanged()
  }

  async function setCategory(categoryId: string) {
    const { error } = await supabase.from('rooms').update({ category_id: categoryId || null }).eq('id', room.id)
    if (error) return alert(error.message)
    onCategoryChanged()
  }

  async function copy() {
    await navigator.clipboard.writeText(exportUrl(room))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="card space-y-4">
      <div className="flex items-center gap-3">
        <div className="me-auto">
          <div className="font-semibold">{room.name}</div>
          <div className="text-xs text-stone-500">
            {room.capacity} pers. · {Number(room.base_price_mad).toLocaleString()} MAD
          </div>
        </div>
        <button className="text-xs text-red-600 hover:underline" onClick={onDelete}>
          {t('common.delete')}
        </button>
      </div>

      {categories.length > 0 && (
        <div>
          <label className="label">{t('rooms.category')}</label>
          <select className="input" value={room.category_id ?? ''} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{t('rooms.noCategory')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {isPro && (
      <>
      <div>
        <div className="label">{t('rooms.icalExport')}</div>
        <div className="flex gap-2">
          <input className="input font-mono text-xs" dir="ltr" readOnly value={exportUrl(room)} />
          <button className="btn-ghost" type="button" onClick={copy}>
            {copied ? t('common.copied') : t('common.copy')}
          </button>
        </div>
      </div>

      <div>
        <div className="label">{t('rooms.icalImport')}</div>
        <ul className="mb-2 space-y-1">
          {feeds.map((f) => (
            <li key={f.id} className="flex items-center gap-2 text-xs">
              <span className="rounded bg-stone-100 px-2 py-0.5">{t(`source.${f.source}`)}</span>
              <span className="truncate font-mono text-stone-500" dir="ltr">
                {f.url}
              </span>
              <span className="ms-auto whitespace-nowrap text-stone-400">
                {t('rooms.lastSync')} : {f.last_synced_at ? format(parseISO(f.last_synced_at), 'dd/MM HH:mm') : t('rooms.never')}
              </span>
              <button className="text-red-600" onClick={() => removeFeed(f.id)} aria-label="delete">
                ×
              </button>
            </li>
          ))}
        </ul>
        <form onSubmit={addFeed} className="flex gap-2">
          <select className="input w-36" value={source} onChange={(e) => setSource(e.target.value as BookingSource)}>
            {SOURCES.filter((s) => s !== 'direct').map((s) => (
              <option key={s} value={s}>
                {t(`source.${s}`)}
              </option>
            ))}
          </select>
          <input
            className="input"
            dir="ltr"
            type="url"
            required
            placeholder={t('rooms.feedUrl')}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <button className="btn-ghost">{t('common.add')}</button>
        </form>
      </div>
      </>
      )}
    </div>
  )
}
