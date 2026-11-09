import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo } from '../components/Layout'
import { dateLocale } from '../lib/dates'
import { compressImage } from '../lib/image'
import { supabase } from '../lib/supabase'
import type { CleanStatus } from '../lib/types'

interface Task {
  cleaner: string | null
  started_at: string | null
  finished_at: string | null
  supervisor: string | null
  inspected_at: string | null
  result: 'approved' | 'rejected' | null
  note: string | null
  clean_photos: number
  issues: number
}
interface Room {
  id: string
  name: string
  status: CleanStatus
  departure: boolean
  arrival: boolean
  stayover: boolean
  task: Task | null
}
interface Board {
  property_id: string
  property: string
  date: string
  has_pin: boolean
  rooms: Room[]
}

const ISSUES = ['leak', 'broken', 'missing', 'stain', 'electric', 'other'] as const
const STATUS_STYLE: Record<CleanStatus, string> = {
  dirty: 'bg-red-50 text-red-700 ring-red-200',
  in_progress: 'bg-amber-50 text-amber-800 ring-amber-200',
  clean: 'bg-zellige-50 text-zellige-700 ring-zellige-50',
  inspected: 'bg-emerald-600 text-white ring-emerald-600',
}
const hhmm = (s: string | null) => (s ? format(new Date(s), 'HH:mm') : '')

/** Une chambre est "à faire" si elle est sale, en cours, refusée, ou s'il y a un départ et qu'elle n'est pas encore faite */
const needsWork = (r: Room) =>
  r.status === 'dirty' || r.status === 'in_progress' || r.task?.result === 'rejected' || (r.departure && !r.task?.finished_at)

/** Statut affiché : un départ du jour pas encore traité est "à faire", comme dans l'admin */
const shownStatus = (r: Room): CleanStatus => (r.status === 'clean' && r.departure && !r.task?.finished_at ? 'dirty' : r.status)

export function HousekeepingApp() {
  const { token = '' } = useParams()
  const { t, i18n } = useTranslation()
  const [board, setBoard] = useState<Board | null | undefined>(undefined)
  const [name, setName] = useState(localStorage.getItem('hkName') ?? '')
  const [openId, setOpenId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('hk_board', { p_token: token })
    setBoard((data as Board) ?? null)
  }, [token])

  useEffect(() => {
    load()
    const id = setInterval(load, 30000) // rafraîchit toutes les 30 s (plusieurs femmes de chambre en parallèle)
    return () => clearInterval(id)
  }, [load])

  useEffect(() => {
    localStorage.setItem('hkName', name)
  }, [name])

  if (board === undefined) return <div className="flex min-h-screen items-center justify-center text-stone-400">{t('common.loading')}</div>
  if (board === null)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-sand-50 p-8 text-center">
        <Logo className="h-12 w-12" />
        <p className="text-stone-600">{t('hkapp.invalid')}</p>
      </div>
    )

  const open = board.rooms.find((r) => r.id === openId)
  const todo = board.rooms.filter(needsWork)
  const rest = board.rooms.filter((r) => !needsWork(r))

  return (
    <div className="min-h-screen bg-sand-50 pb-10">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-sand-200 bg-white/95 px-4 py-3 backdrop-blur">
        <Logo className="h-8 w-8" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display font-semibold">
            {t('hkapp.title')} · {board.property}
          </div>
          <div className="text-xs text-stone-500 capitalize">{format(parseISO(board.date), 'EEEE d MMMM', { locale: dateLocale(i18n.language) })}</div>
        </div>
        <LanguageSwitcher />
      </header>

      <div className="mx-auto max-w-lg space-y-4 p-4">
        <label className="block rounded-2xl bg-white p-4 shadow-sm">
          <span className="label">{t('hkapp.yourName')}</span>
          <input className="input text-base" placeholder={t('hkapp.namePh')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" />
        </label>

        {open ? (
          <RoomDetail room={open} board={board} token={token} name={name} onBack={() => setOpenId(null)} onChanged={load} />
        ) : (
          <>
            {[
              { title: t('hkapp.toDo'), rooms: todo },
              { title: t('hkapp.others'), rooms: rest },
            ].map(
              (g) =>
                g.rooms.length > 0 && (
                  <section key={g.title} className="space-y-2">
                    <div className="eyebrow px-1">
                      {g.title} · {g.rooms.length}
                    </div>
                    {g.rooms.map((r) => (
                      <button key={r.id} onClick={() => setOpenId(r.id)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-start shadow-sm active:scale-[0.99]">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">{r.name}</div>
                          <div className="text-xs text-stone-500">
                            {situation(r, t)}
                            {r.task?.cleaner && ` · ${r.task.cleaner}`}
                          </div>
                        </div>
                        <span className={`chip ${STATUS_STYLE[shownStatus(r)]}`}>{t(`hk.${shownStatus(r)}`)}</span>
                        <span className="text-stone-300">›</span>
                      </button>
                    ))}
                  </section>
                ),
            )}
          </>
        )}
      </div>
    </div>
  )
}

function situation(r: Room, t: (k: string) => string) {
  if (r.departure && r.arrival) return t('hk.turnover')
  if (r.departure) return t('hk.departure')
  if (r.arrival) return t('hk.arrival')
  if (r.stayover) return t('hk.stayover')
  return t('hk.vacant')
}

function RoomDetail({ room, board, token, name, onBack, onChanged }: { room: Room; board: Board; token: string; name: string; onBack: () => void; onChanged: () => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [issueOpen, setIssueOpen] = useState(false)
  const [category, setCategory] = useState<(typeof ISSUES)[number]>('leak')
  const [note, setNote] = useState('')
  const [supName, setSupName] = useState(localStorage.getItem('hkSupervisor') ?? '')
  const [pin, setPin] = useState('')
  const [supNote, setSupNote] = useState('')

  const task = room.task
  const started = !!task?.started_at && task.result !== 'rejected'
  const finished = !!task?.finished_at
  const nameOk = name.trim().length >= 2

  async function run(key: string, fn: () => Promise<{ error: { message: string } | null }>) {
    setBusy(key)
    setMsg(null)
    const { error } = await fn()
    setBusy(null)
    if (error) setMsg(error.message)
    await onChanged()
    return !error
  }

  async function upload(file: File, kind: 'clean' | 'issue') {
    if (!nameOk) return setMsg(t('hkapp.needName'))
    setBusy(kind)
    setMsg(null)
    const blob = await compressImage(file)
    const path = `${board.property_id}/${token}/${room.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
    const up = await supabase.storage.from('hk-photos').upload(path, blob, { contentType: 'image/jpeg' })
    if (up.error) {
      setBusy(null)
      return setMsg(up.error.message)
    }
    const ok = await run(kind, async () =>
      supabase.rpc('hk_add_photo', {
        p_token: token,
        p_room: room.id,
        p_path: path,
        p_kind: kind,
        p_category: kind === 'issue' ? category : null,
        p_note: kind === 'issue' ? note : null,
        p_name: name,
      }),
    )
    if (ok) {
      setMsg(t('hkapp.sent'))
      if (kind === 'issue') {
        setIssueOpen(false)
        setNote('')
      }
    }
  }

  async function inspect(ok: boolean) {
    localStorage.setItem('hkSupervisor', supName)
    setBusy(ok ? 'approve' : 'reject')
    const { data } = await supabase.rpc('hk_check_pin', { p_token: token, p_pin: pin })
    if (data !== 'ok') {
      setBusy(null)
      return setMsg(t(data === 'locked' ? 'hkapp.locked' : data === 'no_pin' ? 'hkapp.noPin' : 'hkapp.wrongPin'))
    }
    await run(ok ? 'approve' : 'reject', async () =>
      supabase.rpc('hk_inspect', { p_token: token, p_room: room.id, p_supervisor: supName, p_pin: pin, p_ok: ok, p_note: supNote }),
    )
    setPin('')
    setSupNote('')
  }

  const big = 'btn w-full py-4 text-base'
  const photoBtn = (kind: 'clean' | 'issue', label: string, cls: string) => (
    <label className={`${big} ${cls} cursor-pointer`}>
      📷 {busy === kind ? t('hkapp.uploading') : label}
      <input type="file" accept="image/*" capture="environment" className="hidden" disabled={!!busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], kind)} />
    </label>
  )

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="text-sm text-stone-500">
        {t('hkapp.back')}
      </button>
      <div className="rounded-2xl bg-white p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <h1 className="font-display text-2xl font-semibold">{room.name}</h1>
            <div className="text-sm text-stone-500">{situation(room, t)}</div>
          </div>
          <span className={`chip ${STATUS_STYLE[shownStatus(room)]}`}>{t(`hk.${shownStatus(room)}`)}</span>
        </div>
        {task && (
          <ul className="mt-3 space-y-1 text-sm text-stone-600">
            {task.started_at && task.cleaner && <li>🧹 {t('hkapp.startedBy', { name: task.cleaner, time: hhmm(task.started_at) })}</li>}
            {task.finished_at && <li>✅ {t('hkapp.finishedAt', { time: hhmm(task.finished_at) })}</li>}
            {(task.clean_photos > 0 || task.issues > 0) && <li>📷 {t('hkapp.photos', { clean: task.clean_photos, issues: task.issues })}</li>}
            {task.result === 'approved' && <li className="font-medium text-emerald-700">✔ {t('hkapp.approvedBy', { name: task.supervisor, time: hhmm(task.inspected_at) })}</li>}
            {task.result === 'rejected' && <li className="font-medium text-red-700">✖ {t('hkapp.rejectedBy', { name: task.supervisor, note: task.note ?? '' })}</li>}
          </ul>
        )}
      </div>

      {msg && <p className="rounded-xl bg-white px-4 py-3 text-center text-sm font-medium shadow-sm">{msg}</p>}

      {/* Femme de chambre */}
      {!started && (
        <button
          className={`${big} bg-ink text-white`}
          disabled={!!busy}
          onClick={() => (nameOk ? run('start', async () => supabase.rpc('hk_start', { p_token: token, p_room: room.id, p_name: name })) : setMsg(t('hkapp.needName')))}
        >
          {t('hkapp.start')}
        </button>
      )}
      {started && !finished && (
        <div className="space-y-3">
          {photoBtn('clean', t('hkapp.photoClean'), 'bg-white text-ink shadow-sm')}
          <button className={`${big} bg-white text-red-700 shadow-sm`} onClick={() => setIssueOpen(!issueOpen)}>
            ⚠️ {t('hkapp.reportIssue')}
          </button>
          {issueOpen && <IssueForm category={category} setCategory={setCategory} note={note} setNote={setNote} photoBtn={photoBtn} />}
          <button
            className={`${big} bg-zellige-500 text-white`}
            disabled={!!busy}
            onClick={() => run('finish', async () => supabase.rpc('hk_finish', { p_token: token, p_room: room.id, p_name: name }))}
          >
            ✓ {t('hkapp.finish')}
          </button>
        </div>
      )}
      {finished && (
        <div className="space-y-3">
          {/* une réclamation reste possible après le ménage */}
          <button className={`${big} bg-white text-red-700 shadow-sm`} onClick={() => setIssueOpen(!issueOpen)}>
            ⚠️ {t('hkapp.reportIssue')}
          </button>
          {issueOpen && <IssueForm category={category} setCategory={setCategory} note={note} setNote={setNote} photoBtn={photoBtn} />}
        </div>
      )}

      {/* Responsable */}
      {finished && task?.result !== 'approved' && (
        <section className="space-y-3 rounded-2xl border-2 border-dashed border-sand-200 bg-white p-4">
          <div className="eyebrow">{t('hkapp.supervisor')}</div>
          {!task?.result && <p className="text-sm text-amber-700">{t('hkapp.waitingCheck')}</p>}
          {!board.has_pin ? (
            <p className="text-sm text-stone-500">{t('hkapp.noPin')}</p>
          ) : (
            <>
              <input className="input text-base" placeholder={t('hkapp.supervisorName')} value={supName} onChange={(e) => setSupName(e.target.value)} />
              <input className="input text-base tracking-[0.4em]" type="password" inputMode="numeric" autoComplete="off" placeholder={t('hkapp.pin')} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} />
              <textarea className="input text-base" rows={2} placeholder={t('hkapp.rejectNote')} value={supNote} onChange={(e) => setSupNote(e.target.value)} />
              <div className="grid grid-cols-2 gap-2">
                <button className={`${big} bg-red-600 text-white`} disabled={!!busy || supName.trim().length < 2 || pin.length < 4} onClick={() => inspect(false)}>
                  {t('hkapp.reject')}
                </button>
                <button className={`${big} bg-emerald-600 text-white`} disabled={!!busy || supName.trim().length < 2 || pin.length < 4} onClick={() => inspect(true)}>
                  {t('hkapp.approve')}
                </button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  )
}

function IssueForm({
  category,
  setCategory,
  note,
  setNote,
  photoBtn,
}: {
  category: (typeof ISSUES)[number]
  setCategory: (c: (typeof ISSUES)[number]) => void
  note: string
  setNote: (s: string) => void
  photoBtn: (kind: 'clean' | 'issue', label: string, cls: string) => ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3 rounded-2xl bg-red-50 p-4">
      <div className="label">{t('hkapp.issueType')}</div>
      <div className="flex flex-wrap gap-2">
        {ISSUES.map((c) => (
          <button key={c} type="button" onClick={() => setCategory(c)} className={`rounded-full px-3 py-1.5 text-sm ${category === c ? 'bg-red-600 text-white' : 'bg-white text-red-700'}`}>
            {t(`hkapp.${c}`)}
          </button>
        ))}
      </div>
      <textarea className="input text-base" rows={2} maxLength={500} placeholder={t('hkapp.issueNote')} value={note} onChange={(e) => setNote(e.target.value)} />
      {photoBtn('issue', t('hkapp.sendIssue'), 'bg-red-600 text-white')}
    </div>
  )
}
