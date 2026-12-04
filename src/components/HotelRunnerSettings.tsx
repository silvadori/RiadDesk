import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../lib/AppContext'
import { dateLocale } from '../lib/dates'
import { confirmDialog } from '../lib/dialog'
import { supabase } from '../lib/supabase'
import type { HotelRunnerRoomMapping, HotelRunnerSyncLog } from '../lib/types'

interface HrRoom {
  inv_code: string
  rate_code: string
  name: string
  capacity: number | null
  sales_currency: string
  availability_update: boolean
  price_update: boolean
  channel_codes: string[]
}
interface Status {
  configured: boolean
  hr_id: string | null
  enabled: boolean
  push_enabled: boolean
  last_sync_at: string | null
  last_error: string | null
  webhook_configured: boolean
}

/** Paramètres → Canaux : intégration HotelRunner (propriétaire uniquement).
 *  Lecture seule par défaut ; l'envoi (push) est derrière un interrupteur séparé. */
export function HotelRunnerSettings() {
  const { t, i18n } = useTranslation()
  const { property, rooms, reloadProperties } = useApp()
  const [status, setStatus] = useState<Status | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [pushEnabled, setPushEnabled] = useState(false)
  const [hrId, setHrId] = useState('')
  const [token, setToken] = useState('')
  const [hrRooms, setHrRooms] = useState<HrRoom[]>([])
  const [mappings, setMappings] = useState<Record<string, { room: string; rate: string }>>({})
  const [log, setLog] = useState<HotelRunnerSyncLog[]>([])
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const locale = dateLocale(i18n.language)

  const load = useCallback(async () => {
    if (!property) return
    setEnabled(!!property.hotelrunner_enabled)
    setPushEnabled(!!property.hotelrunner_push_enabled)
    setHrId(property.hotelrunner_hr_id ?? '')
    const [{ data: st }, { data: maps }, { data: lg }] = await Promise.all([
      supabase.functions.invoke('hotelrunner', { body: { action: 'status', property_id: property.id } }),
      supabase.from('hotelrunner_room_mappings').select('*').eq('property_id', property.id),
      supabase.from('hotelrunner_sync_log').select('*').eq('property_id', property.id).order('created_at', { ascending: false }).limit(8),
    ])
    if (st && !st.error) setStatus(st as Status)
    const byRoom: Record<string, { room: string; rate: string }> = {}
    for (const m of (maps ?? []) as HotelRunnerRoomMapping[]) byRoom[m.room_id] = { room: m.hotelrunner_room_id, rate: m.hotelrunner_rate_id ?? '' }
    setMappings(byRoom)
    setLog((lg ?? []) as HotelRunnerSyncLog[])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  async function saveProperty(patch: { hotelrunner_enabled?: boolean; hotelrunner_push_enabled?: boolean } = {}) {
    if (!property) return
    const next = {
      hotelrunner_enabled: patch.hotelrunner_enabled ?? enabled,
      hotelrunner_push_enabled: patch.hotelrunner_push_enabled ?? pushEnabled,
      hotelrunner_hr_id: hrId.trim() || null,
    }
    if (next.hotelrunner_enabled && !next.hotelrunner_hr_id) return setMsg({ ok: false, text: t('settings.hotelrunner.needHrId') })
    const { error } = await supabase.from('properties').update(next).eq('id', property.id)
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: t('settings.hotelrunner.saved') })
    if (!error) reloadProperties()
  }

  async function saveCredentials() {
    if (!property) return
    setBusy('save')
    setMsg(null)
    await saveProperty()
    const { data, error } = await supabase.functions.invoke('hotelrunner', {
      body: { action: 'save_credentials', property_id: property.id, hr_id: hrId.trim() || undefined, token: token.trim() || undefined },
    })
    setBusy(null)
    if (error || data?.error) return setMsg({ ok: false, text: data?.error ?? error?.message ?? 'Erreur' })
    setToken('')
    setMsg({ ok: true, text: t('settings.hotelrunner.saved') })
    load()
  }

  async function testConnection() {
    if (!property) return
    setBusy('test')
    setMsg(null)
    await saveProperty()
    const { data, error } = await supabase.functions.invoke('hotelrunner', {
      body: {
        action: 'test_connection',
        property_id: property.id,
        hr_id: hrId.trim() || undefined,
        token: token.trim() || undefined,
      },
    })
    setBusy(null)
    if (error || data?.error) return setMsg({ ok: false, text: data?.error ?? error?.message ?? 'Erreur' })
    setHrRooms(data.rooms ?? [])
    setMsg({ ok: true, text: t('settings.hotelrunner.testOk', { count: (data.rooms ?? []).length }) })
    load()
  }

  async function saveMapping(roomId: string, invCode: string) {
    if (!property) return
    const hrRoom = hrRooms.find((r) => r.inv_code === invCode)
    const rate = hrRoom?.rate_code ?? mappings[roomId]?.rate ?? ''
    setMappings((prev) => ({ ...prev, [roomId]: { room: invCode, rate } }))
    if (!invCode) {
      const { error } = await supabase.from('hotelrunner_room_mappings').delete().eq('room_id', roomId)
      if (error) setMsg({ ok: false, text: error.message })
      return
    }
    const { error } = await supabase
      .from('hotelrunner_room_mappings')
      .upsert({ property_id: property.id, room_id: roomId, hotelrunner_room_id: invCode, hotelrunner_rate_id: rate || null }, { onConflict: 'room_id' })
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: t('settings.hotelrunner.saved') })
  }

  async function syncNow(full: boolean) {
    if (!property) return
    setBusy(full ? 'full' : 'sync')
    setMsg(null)
    const { data, error } = await supabase.functions.invoke('hotelrunner', { body: { action: 'sync_now', property_id: property.id, full } })
    setBusy(null)
    if (error || data?.error) return setMsg({ ok: false, text: data?.error ?? error?.message ?? 'Erreur' })
    setMsg({
      ok: true,
      text: t('settings.hotelrunner.syncDone', {
        imported: data.pull?.imported ?? 0,
        updated: data.pull?.updated ?? 0,
        linked: data.pull?.linked ?? 0,
        cancelled: data.pull?.cancelled ?? 0,
      }),
    })
    load()
  }

  async function disconnect() {
    if (!property) return
    if (!(await confirmDialog(t('settings.hotelrunner.disconnectConfirm'), { danger: true }))) return
    setBusy('disconnect')
    const { data, error } = await supabase.functions.invoke('hotelrunner', { body: { action: 'disconnect', property_id: property.id } })
    setBusy(null)
    if (error || data?.error) return setMsg({ ok: false, text: data?.error ?? error?.message ?? 'Erreur' })
    setEnabled(false)
    setPushEnabled(false)
    setHrRooms([])
    setMsg({ ok: true, text: t('settings.hotelrunner.disconnected') })
    reloadProperties()
    load()
  }

  if (!property) return null
  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zellige-50 text-xl">🏨</span>
          <div className="flex-1">
            <h2 className="section-title">{t('settings.hotelrunner.title')}</h2>
            <p className="text-sm text-stone-500">{t('settings.hotelrunner.help')}</p>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                setEnabled(e.target.checked)
                saveProperty({ hotelrunner_enabled: e.target.checked })
              }}
            />
            {enabled ? t('settings.hotelrunner.on') : t('settings.hotelrunner.off')}
          </label>
        </div>

        <p className="rounded-xl bg-zellige-50 px-4 py-2 text-sm text-zellige-700">{t('settings.hotelrunner.readOnlyHelp')}</p>
        {status?.last_error && <p className="rounded-xl bg-red-50 px-4 py-2 text-sm text-red-700">{status.last_error}</p>}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">{t('settings.hotelrunner.hrId')}</label>
            <input className="input" dir="ltr" placeholder="12345" value={hrId} onChange={(e) => setHrId(e.target.value)} onBlur={() => saveProperty()} />
            <p className="mt-1 text-xs text-stone-500">{t('settings.hotelrunner.credentialsHelp')}</p>
          </div>
          <div>
            <label className="label">{t('settings.hotelrunner.token')}</label>
            <input
              className="input"
              dir="ltr"
              type="password"
              autoComplete="off"
              placeholder={status?.configured ? '••••••••' : ''}
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
            <p className="mt-1 text-xs text-stone-500">{status?.configured ? t('settings.hotelrunner.tokenSet') : t('settings.hotelrunner.tokenHelp')}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={saveCredentials} disabled={busy !== null}>
            {busy === 'save' ? t('settings.hotelrunner.saving') : t('settings.hotelrunner.saveCredentials')}
          </button>
          <button className="btn-ghost" onClick={testConnection} disabled={busy !== null}>
            {busy === 'test' ? t('settings.hotelrunner.testing') : t('settings.hotelrunner.test')}
          </button>
          {status?.configured && (
            <button className="btn-ghost text-red-600" onClick={disconnect} disabled={busy !== null}>
              {t('settings.hotelrunner.disconnect')}
            </button>
          )}
        </div>

        <div className="rounded-xl bg-amber-50 px-4 py-3">
          <label className="flex items-start gap-2 text-sm font-medium text-amber-900">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={pushEnabled}
              onChange={(e) => {
                setPushEnabled(e.target.checked)
                saveProperty({ hotelrunner_push_enabled: e.target.checked })
              }}
            />
            {t('settings.hotelrunner.push')}
          </label>
          <p className="mt-1 text-xs text-amber-800">{t('settings.hotelrunner.pushWarning')}</p>
        </div>

        {msg && <p className={`rounded-xl px-4 py-2 text-sm ${msg.ok ? 'bg-zellige-50 text-zellige-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      </section>

      <section className="card space-y-4">
        <div>
          <h2 className="section-title">{t('settings.hotelrunner.mappingTitle')}</h2>
          <p className="text-sm text-stone-500">{t('settings.hotelrunner.mappingHelp')}</p>
        </div>
        {hrRooms.length === 0 && Object.keys(mappings).length === 0 ? (
          <p className="text-sm text-stone-500">{t('settings.hotelrunner.loadLists')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-start text-xs uppercase tracking-wide text-stone-400">
                  <th className="py-2 pe-3 text-start font-medium">{t('settings.hotelrunner.room')}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t('settings.hotelrunner.hrRoom')}</th>
                  <th className="py-2 text-start font-medium">{t('settings.hotelrunner.rateCode')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand-100">
                {rooms.map((room) => {
                  const m = mappings[room.id] ?? { room: '', rate: '' }
                  const options = hrRooms.some((r) => r.inv_code === m.room) || !m.room ? hrRooms : [...hrRooms, { inv_code: m.room, name: m.room } as HrRoom]
                  return (
                    <tr key={room.id}>
                      <td className="py-2 pe-3 font-medium">{room.name}</td>
                      <td className="py-2 pe-3">
                        <select className="input" value={m.room} onChange={(e) => saveMapping(room.id, e.target.value)}>
                          <option value="">{t('settings.hotelrunner.none')}</option>
                          {options.map((r) => (
                            <option key={r.inv_code} value={r.inv_code}>
                              {r.name && r.name !== r.inv_code ? `${r.name} (${r.inv_code})` : r.inv_code}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 text-stone-500">{m.rate || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => syncNow(false)} disabled={busy !== null || !enabled}>
            {busy === 'sync' ? t('settings.hotelrunner.syncing') : t('settings.hotelrunner.syncNow')}
          </button>
          <button className="btn-ghost" onClick={() => syncNow(true)} disabled={busy !== null || !enabled}>
            {busy === 'full' ? t('settings.hotelrunner.syncing') : t('settings.hotelrunner.syncFull')}
          </button>
        </div>
        <p className="text-xs text-stone-500">{t('settings.hotelrunner.syncHelp')}</p>
      </section>

      {log.length > 0 && (
        <section className="card">
          <div className="eyebrow mb-1">{t('settings.hotelrunner.log')}</div>
          <ul className="divide-y divide-sand-100 text-sm">
            {log.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-2 py-1.5">
                <span className={l.status === 'ok' ? 'text-zellige-700' : 'text-red-600'}>{l.status === 'ok' ? '✓' : '✕'}</span>
                <span className="text-xs text-stone-500">{format(parseISO(l.created_at), 'd MMM HH:mm', { locale })}</span>
                <span className="font-medium">{l.action}</span>
                <span className="min-w-0 flex-1 truncate text-ink-soft">
                  {l.status === 'error' ? String((l.detail as { error?: string })?.error ?? '') : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
