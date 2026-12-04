import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../lib/AppContext'
import { dateLocale } from '../lib/dates'
import { supabase } from '../lib/supabase'
import type { ChannexRoomMapping, ChannexSyncLog } from '../lib/types'

interface ChannexOption {
  id: string
  title: string
}
interface ChannexRatePlan extends ChannexOption {
  room_type_id: string | null
}
interface Status {
  configured: boolean
  webhook_configured: boolean
  sandbox: boolean
}

/** Paramètres → Canaux : channel manager Channex (propriétaire uniquement) */
export function ChannexSettings() {
  const { t, i18n } = useTranslation()
  const { property, rooms, reloadProperties } = useApp()
  const [status, setStatus] = useState<Status | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [channexPropertyId, setChannexPropertyId] = useState('')
  const [channexProperties, setChannexProperties] = useState<ChannexOption[]>([])
  const [roomTypes, setRoomTypes] = useState<ChannexOption[]>([])
  const [ratePlans, setRatePlans] = useState<ChannexRatePlan[]>([])
  const [mappings, setMappings] = useState<Record<string, { room_type: string; rate_plan: string }>>({})
  const [log, setLog] = useState<ChannexSyncLog[]>([])
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const locale = dateLocale(i18n.language)

  const load = useCallback(async () => {
    if (!property) return
    setEnabled(!!property.channex_enabled)
    setChannexPropertyId(property.channex_property_id ?? '')
    const [{ data: st }, { data: maps }, { data: lg }] = await Promise.all([
      supabase.functions.invoke('channex', { body: { action: 'status', property_id: property.id } }),
      supabase.from('channex_room_mappings').select('*').eq('property_id', property.id),
      supabase.from('channex_sync_log').select('*').eq('property_id', property.id).order('created_at', { ascending: false }).limit(8),
    ])
    if (st && !st.error) setStatus(st as Status)
    const byRoom: Record<string, { room_type: string; rate_plan: string }> = {}
    for (const m of (maps ?? []) as ChannexRoomMapping[]) byRoom[m.room_id] = { room_type: m.channex_room_type_id, rate_plan: m.channex_rate_plan_id ?? '' }
    setMappings(byRoom)
    setLog((lg ?? []) as ChannexSyncLog[])
  }, [property])

  useEffect(() => {
    load()
  }, [load])

  async function saveProperty(patch: { channex_enabled?: boolean; channex_property_id?: string | null } = {}) {
    if (!property) return
    const next = {
      channex_enabled: patch.channex_enabled ?? enabled,
      channex_property_id: (patch.channex_property_id ?? channexPropertyId).trim() || null,
    }
    if (next.channex_enabled && !next.channex_property_id) return setMsg({ ok: false, text: t('settings.channex.needPropertyId') })
    const { error } = await supabase.from('properties').update(next).eq('id', property.id)
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: t('settings.channex.saved') })
    if (!error) reloadProperties()
  }

  async function testConnection() {
    if (!property) return
    setBusy('test')
    setMsg(null)
    await saveProperty()
    const { data, error } = await supabase.functions.invoke('channex', {
      body: { action: 'test_connection', property_id: property.id, channex_property_id: channexPropertyId.trim() || undefined },
    })
    setBusy(null)
    if (error || data?.error) return setMsg({ ok: false, text: data?.error ?? error?.message ?? 'Erreur' })
    setChannexProperties(data.properties ?? [])
    setRoomTypes(data.room_types ?? [])
    setRatePlans(data.rate_plans ?? [])
    setMsg({ ok: true, text: t('settings.channex.testOk', { count: (data.properties ?? []).length }) })
    load()
  }

  async function saveMapping(roomId: string, roomType: string, ratePlan: string) {
    if (!property) return
    setMappings((prev) => ({ ...prev, [roomId]: { room_type: roomType, rate_plan: ratePlan } }))
    if (!roomType) {
      const { error } = await supabase.from('channex_room_mappings').delete().eq('room_id', roomId)
      if (error) setMsg({ ok: false, text: error.message })
      return
    }
    const { error } = await supabase
      .from('channex_room_mappings')
      .upsert({ property_id: property.id, room_id: roomId, channex_room_type_id: roomType, channex_rate_plan_id: ratePlan || null }, { onConflict: 'room_id' })
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: t('settings.channex.saved') })
  }

  async function syncNow() {
    if (!property) return
    setBusy('sync')
    setMsg(null)
    const { data, error } = await supabase.functions.invoke('channex', { body: { action: 'sync_now', property_id: property.id } })
    setBusy(null)
    if (error || data?.error) return setMsg({ ok: false, text: data?.error ?? error?.message ?? 'Erreur' })
    setMsg({
      ok: true,
      text: t('settings.channex.syncDone', {
        availability: data.availability?.values ?? 0,
        rates: data.rates?.values ?? 0,
        bookings: data.bookings?.imported ?? 0,
      }),
    })
    load()
  }

  if (!property) return null
  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zellige-50 text-xl">🔗</span>
          <div className="flex-1">
            <h2 className="section-title">{t('settings.channex.title')}</h2>
            <p className="text-sm text-stone-500">{t('settings.channex.help')}</p>
          </div>
          {status && (
            <span className={`chip ring-1 ${status.sandbox ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-zellige-50 text-zellige-700 ring-zellige-100'}`}>
              {status.sandbox ? t('settings.channex.sandbox') : t('settings.channex.production')}
            </span>
          )}
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                setEnabled(e.target.checked)
                saveProperty({ channex_enabled: e.target.checked })
              }}
            />
            {enabled ? t('settings.channex.on') : t('settings.channex.off')}
          </label>
        </div>

        {status && !status.configured && <p className="rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-800">{t('settings.channex.notConfigured')}</p>}

        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <div>
            <label className="label">{t('settings.channex.propertyId')}</label>
            <input
              className="input"
              dir="ltr"
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              value={channexPropertyId}
              onChange={(e) => setChannexPropertyId(e.target.value)}
              onBlur={() => saveProperty()}
            />
            <p className="mt-1 text-xs text-stone-500">{t('settings.channex.propertyIdHelp')}</p>
          </div>
          <button className="btn-ghost" onClick={testConnection} disabled={busy !== null}>
            {busy === 'test' ? t('settings.channex.testing') : t('settings.channex.test')}
          </button>
        </div>

        {channexProperties.length > 0 && (
          <div>
            <label className="label">{t('settings.channex.selectProperty')}</label>
            <select
              className="input"
              value={channexPropertyId}
              onChange={(e) => {
                setChannexPropertyId(e.target.value)
                saveProperty({ channex_property_id: e.target.value })
              }}
            >
              <option value="">{t('settings.channex.none')}</option>
              {channexProperties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {msg && <p className={`rounded-xl px-4 py-2 text-sm ${msg.ok ? 'bg-zellige-50 text-zellige-700' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
      </section>

      <section className="card space-y-4">
        <div>
          <h2 className="section-title">{t('settings.channex.mappingTitle')}</h2>
          <p className="text-sm text-stone-500">{t('settings.channex.mappingHelp')}</p>
        </div>
        {roomTypes.length === 0 ? (
          <p className="text-sm text-stone-500">{t('settings.channex.loadLists')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-start text-xs uppercase tracking-wide text-stone-400">
                  <th className="py-2 pe-3 text-start font-medium">{t('settings.channex.room')}</th>
                  <th className="py-2 pe-3 text-start font-medium">{t('settings.channex.roomType')}</th>
                  <th className="py-2 text-start font-medium">{t('settings.channex.ratePlan')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand-100">
                {rooms.map((room) => {
                  const m = mappings[room.id] ?? { room_type: '', rate_plan: '' }
                  const plans = ratePlans.filter((rp) => !rp.room_type_id || rp.room_type_id === m.room_type)
                  return (
                    <tr key={room.id}>
                      <td className="py-2 pe-3 font-medium">{room.name}</td>
                      <td className="py-2 pe-3">
                        <select className="input" value={m.room_type} onChange={(e) => saveMapping(room.id, e.target.value, '')}>
                          <option value="">{t('settings.channex.none')}</option>
                          {roomTypes.map((rt) => (
                            <option key={rt.id} value={rt.id}>
                              {rt.title}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2">
                        <select className="input" value={m.rate_plan} disabled={!m.room_type} onChange={(e) => saveMapping(room.id, m.room_type, e.target.value)}>
                          <option value="">{t('settings.channex.none')}</option>
                          {plans.map((rp) => (
                            <option key={rp.id} value={rp.id}>
                              {rp.title}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <button className="btn-primary" onClick={syncNow} disabled={busy !== null || !enabled}>
          {busy === 'sync' ? t('settings.channex.syncing') : t('settings.channex.syncNow')}
        </button>
      </section>

      {log.length > 0 && (
        <section className="card">
          <div className="eyebrow mb-1">{t('settings.channex.log')}</div>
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
