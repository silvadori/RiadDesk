import { format } from 'date-fns'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import scriptTemplate from '../../integrations/google-sheet/RiadDesk.gs?raw'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import { Modal } from './Modal'
import { ProGate } from './ProGate'
import { confirmDialog } from '../lib/dialog'

const FUNCTION_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sheet-sync`

interface LogRow {
  id: string
  direction: 'sheet_to_app' | 'app_to_sheet' | 'setup'
  ok: boolean
  message: string
  created_at: string
}

export function SheetSyncModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const { property, isPro } = useApp()
  const [token, setToken] = useState<string | null>(null)
  const [link, setLink] = useState<{ last_push_at: string | null; last_pull_at: string | null } | null>(null)
  const [log, setLog] = useState<LogRow[]>([])
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    async (regenerate = false) => {
      if (!property || !isPro) return
      const { data, error } = await supabase.rpc('sheet_link', { p_property: property.id, p_regenerate: regenerate })
      if (error) return setError(error.message)
      setToken(data as string)
      const [l, lg] = await Promise.all([
        supabase.from('sheet_links').select('last_push_at, last_pull_at').eq('property_id', property.id).maybeSingle(),
        supabase.from('sheet_sync_log').select('*').eq('property_id', property.id).order('created_at', { ascending: false }).limit(20),
      ])
      setLink(l.data)
      setLog(lg.data ?? [])
    },
    [property, isPro],
  )

  useEffect(() => {
    load()
  }, [load])

  const script = token ? scriptTemplate.replace('__RIADDESK_URL__', FUNCTION_URL).replace('__RIADDESK_TOKEN__', token) : ''
  const connected = log.some((l) => l.direction === 'setup')
  const when = (s: string | null) => (s ? format(new Date(s), 'dd/MM HH:mm') : t('rooms.never'))

  return (
    <Modal title={t('sheet.title')} onClose={onClose}>
      <ProGate feature="sheet" compact>
      <div className="max-h-[75vh] space-y-5 overflow-y-auto pe-1 text-sm">
        <p className="text-stone-600">{t('sheet.intro')}</p>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-sand-50 p-3">
            <div className="eyebrow">{t('sheet.status')}</div>
            <div className={`mt-1 font-medium ${connected ? 'text-zellige-700' : 'text-stone-500'}`}>{connected ? `✓ ${t('sheet.connected')}` : t('sheet.notConnected')}</div>
          </div>
          <div className="rounded-xl bg-sand-50 p-3">
            <div className="eyebrow">{t('sheet.lastPush')}</div>
            <div className="mt-1 font-medium">{when(link?.last_push_at ?? null)}</div>
          </div>
          <div className="rounded-xl bg-sand-50 p-3">
            <div className="eyebrow">{t('sheet.lastPull')}</div>
            <div className="mt-1 font-medium">{when(link?.last_pull_at ?? null)}</div>
          </div>
        </div>

        <ol className="list-decimal space-y-2 ps-5 text-stone-700">
          <li>{t('sheet.step1')}</li>
          <li>{t('sheet.step2')}</li>
          <li>{t('sheet.step3')}</li>
          <li>{t('sheet.step4')}</li>
        </ol>

        <div className="flex flex-wrap gap-2">
          <button
            className="btn-primary"
            disabled={!script}
            onClick={async () => {
              await navigator.clipboard.writeText(script)
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            }}
          >
            {copied ? `✓ ${t('common.copied')}` : t('sheet.copyScript')}
          </button>
          <button className="btn text-stone-500 hover:text-red-600" onClick={async () => (await confirmDialog(t('sheet.regenerateConfirm'), { danger: true })) && load(true)}>
            ↻ {t('sheet.regenerate')}
          </button>
        </div>
        {error && <p className="text-red-600">{error}</p>}

        <div className="rounded-xl border border-sand-200 p-3 text-xs text-stone-600">
          <div className="mb-1 font-medium text-ink">{t('sheet.rulesTitle')}</div>
          <ul className="list-disc space-y-1 ps-4">
            <li>{t('sheet.rule1')}</li>
            <li>{t('sheet.rule2')}</li>
            <li>{t('sheet.rule3')}</li>
            <li>{t('sheet.rule4')}</li>
          </ul>
        </div>

        {log.length > 0 && (
          <div>
            <div className="eyebrow mb-2">{t('sheet.log')}</div>
            <ul className="divide-y divide-sand-100 rounded-xl border border-sand-200">
              {log.map((l) => (
                <li key={l.id} className="flex gap-3 px-3 py-2 text-xs">
                  <span className={l.ok ? 'text-zellige-700' : 'text-red-600'}>{l.ok ? '✓' : '✖'}</span>
                  <span className="w-20 shrink-0 text-stone-400">{format(new Date(l.created_at), 'dd/MM HH:mm')}</span>
                  <span className="w-24 shrink-0 text-stone-500">{t(`sheet.dir_${l.direction}`)}</span>
                  <span className="min-w-0 flex-1 text-stone-700">{l.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      </ProGate>
    </Modal>
  )
}
