import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ProGate } from '../components/ProGate'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import { SOURCES, type BookingSource, type IcalFeed, type Room } from '../lib/types'
import { confirmDialog } from '../lib/dialog'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined

function exportUrl(room: Room) {
  return `${SUPABASE_URL}/functions/v1/ical-export?token=${room.ical_export_token}`
}

export function Rooms() {
  const { t } = useTranslation()
  const { property, rooms, reloadRooms } = useApp()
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

      <div className="space-y-4">
        {rooms.map((room) => (
          <RoomCard
            key={room.id}
            room={room}
            feeds={feeds.filter((f) => f.room_id === room.id)}
            onFeedsChanged={loadFeeds}
            onDelete={() => deleteRoom(room)}
          />
        ))}
      </div>
    </div>
  )
}

function RoomCard({
  room,
  feeds,
  onFeedsChanged,
  onDelete,
}: {
  room: Room
  feeds: IcalFeed[]
  onFeedsChanged: () => void
  onDelete: () => void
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
