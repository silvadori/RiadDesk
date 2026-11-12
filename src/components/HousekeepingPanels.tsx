import { format } from 'date-fns'
import QRCode from 'qrcode'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import { confirmDialog } from '../lib/dialog'
import { Dialog } from './Modal'

/** QR code de la web app ménage + code PIN du responsable */
export function HousekeepingQr() {
  const { t } = useTranslation()
  const { property } = useApp()
  const [token, setToken] = useState<string | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [hasPin, setHasPin] = useState(false)
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const url = token ? `${window.location.origin}/menage/${token}` : ''

  const load = useCallback(
    async (regenerate = false) => {
      if (!property) return
      const { data, error } = await supabase.rpc('hk_link', { p_property: property.id, p_regenerate: regenerate })
      if (error) return setMsg(error.message)
      setToken(data as string)
      const { data: link } = await supabase.from('housekeeping_links').select('supervisor_pin_hash').eq('property_id', property.id).maybeSingle()
      setHasPin(!!link?.supervisor_pin_hash)
    },
    [property],
  )

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (url) QRCode.toDataURL(url, { width: 480, margin: 1, color: { dark: '#1f1b16', light: '#ffffff' } }).then(setQr)
  }, [url])

  async function savePin(e: FormEvent) {
    e.preventDefault()
    if (!property) return
    const { error } = await supabase.rpc('hk_set_pin', { p_property: property.id, p_pin: pin })
    setMsg(error ? error.message : t('hk.pinSet'))
    if (!error) {
      setPin('')
      setHasPin(true)
    }
  }

  function printQr() {
    const w = window.open('', '_blank', 'width=600,height=800')
    if (!w || !qr) return
    w.document.write(
      `<html><head><title>QR ménage</title></head><body style="font-family:system-ui;text-align:center;padding:40px">
       <h1 style="margin:0">${property?.name ?? ''}</h1><h2 style="font-weight:400;margin:8px 0 24px">Ménage · التنظيف · Housekeeping</h2>
       <img src="${qr}" style="width:360px"/><p style="color:#666">Scannez avec l'appareil photo du téléphone</p>
       <script>window.onload=()=>window.print()</script></body></html>`,
    )
    w.document.close()
  }

  return (
    <section className="card grid gap-6 md:grid-cols-[200px_1fr]">
      <div className="flex items-center justify-center rounded-xl bg-sand-50 p-3">
        {qr ? <img src={qr} alt="QR code ménage" className="w-full max-w-[180px]" /> : <div className="h-40" />}
      </div>
      <div className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold">{t('hk.qrTitle')}</h2>
          <p className="text-sm text-stone-600">{t('hk.qrHelp')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn-primary" href={url} target="_blank" rel="noreferrer">
            ↗ {t('hk.openApp')}
          </a>
          <button
            className="btn-ghost"
            onClick={async () => {
              await navigator.clipboard.writeText(url)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            {copied ? t('common.copied') : t('hk.copyLink')}
          </button>
          <button className="btn-ghost" onClick={printQr}>
            🖨 {t('hk.print')}
          </button>
          <button className="btn text-stone-500 hover:text-red-600" onClick={async () => (await confirmDialog(t('hk.regenerateConfirm'), { danger: true })) && load(true)}>
            ↻ {t('hk.regenerate')}
          </button>
        </div>
        <form onSubmit={savePin} className="flex flex-wrap items-end gap-2 border-t border-sand-100 pt-4">
          <div>
            <label className="label">{t('hk.pinTitle')}</label>
            <input
              className="input w-40 tracking-[0.3em]"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              pattern="\d{4,8}"
              required
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
            />
          </div>
          <button className="btn-ghost">{t('hk.savePin')}</button>
          <span className={`chip ${hasPin ? 'bg-zellige-50 text-zellige-700 ring-zellige-50' : 'bg-red-50 text-red-700 ring-red-200'}`}>
            {hasPin ? `✓ ${t('hk.pinSet')}` : t('hk.pinMissing')}
          </span>
          <p className="w-full text-xs text-stone-400">{t('hk.pinHelp')}</p>
          {msg && <p className="w-full text-sm text-zellige-700">{msg}</p>}
        </form>
      </div>
    </section>
  )
}

interface TaskRow {
  id: string
  room_id: string
  cleaner_name: string | null
  started_at: string | null
  finished_at: string | null
  supervisor_name: string | null
  inspected_at: string | null
  result: 'approved' | 'rejected' | null
  supervisor_note: string | null
}
interface PhotoRow {
  id: string
  task_id: string
  kind: 'clean' | 'issue' | 'inspection'
  category: string | null
  note: string | null
  path: string | null
  audio_path: string | null
  author_name: string | null
  resolved: boolean
  created_at: string
  url?: string
  audioUrl?: string
  hk_tasks?: { room_id: string } | null
}

const hhmm = (s: string | null) => (s ? format(new Date(s), 'HH:mm') : '–')

/** Suivi du jour (qui, quand, photos, contrôle) + réclamations ouvertes */
export function HousekeepingLog({ day, refreshKey }: { day: string; refreshKey: number }) {
  const { t } = useTranslation()
  const { property, rooms } = useApp()
  const [tasks, setTasks] = useState<TaskRow[]>([])
  const [photos, setPhotos] = useState<PhotoRow[]>([])
  const [issues, setIssues] = useState<PhotoRow[]>([])
  const [ticketOf, setTicketOf] = useState<Record<string, string>>({})
  const [zoom, setZoom] = useState<string | null>(null)
  const navigate = useNavigate()

  // liens temporaires vers les photos et les messages vocaux (fichiers privés)
  const sign = async (rows: PhotoRow[]) => {
    const paths = rows.flatMap((r) => [r.path, r.audio_path]).filter((x): x is string => !!x)
    if (!paths.length) return rows
    const { data } = await supabase.storage.from('hk-photos').createSignedUrls(paths, 3600)
    const urls = new Map((data ?? []).map((d) => [d.path, d.signedUrl]))
    return rows.map((r) => ({ ...r, url: (r.path && urls.get(r.path)) || undefined, audioUrl: (r.audio_path && urls.get(r.audio_path)) || undefined }))
  }

  const load = useCallback(async () => {
    if (!property) return
    const { data: tk } = await supabase.from('hk_tasks').select('*').eq('property_id', property.id).eq('task_date', day)
    setTasks(tk ?? [])
    const ids = (tk ?? []).map((x) => x.id)
    const [ph, open] = await Promise.all([
      ids.length ? supabase.from('hk_photos').select('*').in('task_id', ids).order('created_at') : Promise.resolve({ data: [] as PhotoRow[] }),
      supabase.from('hk_photos').select('*, hk_tasks(room_id)').eq('property_id', property.id).eq('kind', 'issue').eq('resolved', false).order('created_at', { ascending: false }),
    ])
    setPhotos(await sign(ph.data ?? []))
    setIssues(await sign(open.data ?? []))
    // tickets de maintenance créés depuis ces réclamations
    const ids2 = (open.data ?? []).map((p) => p.id)
    const { data: tk2 } = ids2.length ? await supabase.from('maintenance_tickets').select('id, hk_photo_id').in('hk_photo_id', ids2) : { data: [] }
    setTicketOf(Object.fromEntries((tk2 ?? []).map((x) => [x.hk_photo_id, x.id])))
  }, [property, day])

  useEffect(() => {
    load()
  }, [load, refreshKey])

  /** Réclamation non technique (tache, manquant) : ticket créé à la demande */
  async function toTicket(p: PhotoRow) {
    if (!property) return
    const { data } = await supabase
      .from('maintenance_tickets')
      .insert({
        property_id: property.id,
        room_id: p.hk_tasks?.room_id ?? tasks.find((x) => x.id === p.task_id)?.room_id ?? null,
        category: p.category === 'leak' || p.category === 'electric' || p.category === 'broken' ? p.category : 'other',
        title: `${t(`hkapp.${p.category ?? 'other'}`)}${p.note ? ` — ${p.note.slice(0, 100)}` : ''}`,
        description: p.note,
        reported_by: p.author_name,
        hk_photo_id: p.id,
      })
      .select('id')
      .single()
    if (data) navigate(`/maintenance?ticket=${data.id}`)
  }

  async function resolve(id: string) {
    await supabase.from('hk_photos').update({ resolved: true }).eq('id', id)
    load()
  }

  const roomOf = (p: PhotoRow) => rooms.find((r) => r.id === (p.hk_tasks?.room_id ?? tasks.find((x) => x.id === p.task_id)?.room_id))?.name
  const thumb = (p: PhotoRow) =>
    !p.url && p.audioUrl ? (
      <span key={p.id} className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-red-50 text-xl ring-2 ring-red-400">🎤</span>
    ) : p.url ? (
      <button key={p.id} onClick={() => setZoom(p.url!)} className="shrink-0">
        <img src={p.url} alt="" className={`h-14 w-14 rounded-lg object-cover ring-2 ${p.kind === 'issue' ? 'ring-red-400' : p.kind === 'inspection' ? 'ring-ink' : 'ring-transparent'}`} />
      </button>
    ) : null

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
      <section className="card p-0">
        <div className="eyebrow border-b border-sand-100 p-4">{t('hk.todayLog')}</div>
        {tasks.length === 0 ? (
          <p className="p-8 text-center text-sm text-stone-400">{t('hk.noLog')}</p>
        ) : (
          <ul className="divide-y divide-sand-100">
            {tasks
              .slice()
              .sort((a, b) => (a.started_at ?? '').localeCompare(b.started_at ?? ''))
              .map((tk) => (
                <li key={tk.id} className="space-y-2 px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <span className="w-48 font-medium">{rooms.find((r) => r.id === tk.room_id)?.name}</span>
                    <span className="text-stone-600">
                      🧹 {tk.cleaner_name ?? '–'} · {hhmm(tk.started_at)} → {hhmm(tk.finished_at)}
                    </span>
                    <span className={tk.result === 'approved' ? 'text-emerald-700' : tk.result === 'rejected' ? 'text-red-700' : 'text-stone-400'}>
                      {t('hk.checkedBy')} : {tk.result ? `${tk.result === 'approved' ? '✔' : '✖'} ${tk.supervisor_name} · ${hhmm(tk.inspected_at)}` : '–'}
                      {tk.supervisor_note && ` — « ${tk.supervisor_note} »`}
                    </span>
                  </div>
                  <div className="flex gap-2 overflow-x-auto">{photos.filter((p) => p.task_id === tk.id && p.url).map(thumb)}</div>
                  {/* messages vocaux de la chambre : réclamation (femme de ménage) ou contrôle (responsable) */}
                  {photos
                    .filter((p) => p.task_id === tk.id && p.audioUrl)
                    .map((p) => (
                      <div key={`a-${p.id}`} className="max-w-md">
                        <div className={`text-xs font-medium ${p.kind === 'inspection' ? 'text-ink' : 'text-red-700'}`}>
                          🎤 {p.kind === 'inspection' ? t('hk.ctrlVoice') : t('voice.listen')} · {p.author_name} · {format(new Date(p.created_at), 'HH:mm')}
                        </div>
                        <audio src={p.audioUrl} controls preload="metadata" className="mt-1 h-9 w-full" />
                      </div>
                    ))}
                </li>
              ))}
          </ul>
        )}
      </section>

      <section className="card p-0">
        <div className="eyebrow border-b border-sand-100 p-4">
          {t('hk.issues')} · {issues.length}
        </div>
        {issues.length === 0 ? (
          <p className="p-8 text-center text-sm text-stone-400">{t('hk.noIssues')}</p>
        ) : (
          <ul className="divide-y divide-sand-100">
            {issues.map((p) => (
              <li key={p.id} className="flex gap-3 p-4">
                {thumb(p)}
                <div className="min-w-0 flex-1 text-sm">
                  <div className="font-medium text-red-700">
                    {t(`hkapp.${p.category ?? 'other'}`)} · {roomOf(p) ?? ''}
                  </div>
                  {p.note && <div className="text-stone-700">{p.note}</div>}
                  {p.audioUrl && (
                    <div className="mt-1.5">
                      <div className="text-xs font-medium text-red-700">🎤 {t('voice.listen')}</div>
                      <audio src={p.audioUrl} controls preload="metadata" className="mt-1 h-9 w-full" />
                      <a href={p.audioUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-brand-600 hover:underline">
                        ↗ {t('voice.open')}
                      </a>
                    </div>
                  )}
                  <div className="text-xs text-stone-400">
                    {p.author_name} · {format(new Date(p.created_at), 'dd/MM HH:mm')}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 text-xs">
                    {ticketOf[p.id] ? (
                      <Link className="font-medium text-brand-600 hover:underline" to={`/maintenance?ticket=${ticketOf[p.id]}`}>
                        🔧 {t('maint.seeTicket')}
                      </Link>
                    ) : (
                      <button className="font-medium text-brand-600 hover:underline" onClick={() => toTicket(p)}>
                        🔧 {t('maint.createTicket')}
                      </button>
                    )}
                    <button className="text-zellige-700 hover:underline" onClick={() => resolve(p.id)}>
                      ✓ {t('hk.resolve')}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {zoom && (
        // agrandissement de la photo : clic n'importe où (ou Échap) pour fermer
        <Dialog onClose={() => setZoom(null)} label="Photo" frame="m-auto max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] backdrop:bg-black/80" className="overflow-hidden bg-transparent">
          <button type="button" className="block" onClick={() => setZoom(null)}>
            <img src={zoom} alt="" className="max-h-[calc(100dvh-2rem)] max-w-full rounded-xl" />
          </button>
        </Dialog>
      )}
    </div>
  )
}
