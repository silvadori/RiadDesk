import { format, parseISO } from 'date-fns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { useParams } from 'react-router-dom'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { Logo } from '../components/Layout'
import { VoiceRecorder, type VoiceNote } from '../components/VoiceRecorder'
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
  /** tous les clients en départ aujourd'hui ont quitté la chambre */
  guest_left: boolean
  arrival: boolean
  arrival_guests: number | null
  stayover: boolean
  task: Task | null
}
interface Board {
  property_id: string
  property: string
  date: string
  has_pin: boolean
  /** équipe qui travaille aujourd'hui (null = aucun employé enregistré : prénom libre) */
  team: string[] | null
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

/** Départ du jour, client encore dans la chambre : on ne peut pas encore faire le ménage */
const occupied = (r: Room) => r.departure && r.guest_left === false && !r.task?.started_at

/** Recouche : le client reste, ménage léger quand il est sorti */
const isStayover = (r: Room) => r.stayover && !r.departure

/** Arrivées du jour d'abord : ce sont les chambres à rendre prêtes en priorité */
const byPriority = (a: Room, b: Room) => Number(b.arrival) - Number(a.arrival)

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

  // prénom mémorisé d'un autre jour : il doit faire partie de l'équipe d'aujourd'hui
  useEffect(() => {
    if (board?.team && name && !board.team.includes(name)) setName('')
  }, [board, name])

  if (board === undefined) return <div className="flex min-h-screen items-center justify-center text-stone-400">{t('common.loading')}</div>
  if (board === null)
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-sand-50 p-8 text-center">
        <Logo className="h-12 w-12" />
        <p className="text-stone-600">{t('hkapp.invalid')}</p>
      </div>
    )

  const open = board.rooms.find((r) => r.id === openId)
  const free = board.rooms.filter((r) => needsWork(r) && !occupied(r) && !isStayover(r)).sort(byPriority)
  const waiting = board.rooms.filter(occupied).sort(byPriority)
  const stay = board.rooms.filter((r) => needsWork(r) && isStayover(r))
  const rest = board.rooms.filter((r) => !needsWork(r) && !occupied(r))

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
        {board.team === null ? (
          <label className="block rounded-2xl bg-white p-4 shadow-sm">
            <span className="label">{t('hkapp.yourName')}</span>
            <input className="input text-base" placeholder={t('hkapp.namePh')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="given-name" />
          </label>
        ) : (
          // anti-triche : seul un membre de l'équipe prévu au planning aujourd'hui peut travailler
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <div className="label">{t('hkapp.whoAreYou')}</div>
            {board.team.length === 0 ? (
              <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{t('hkapp.nobodyToday')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {board.team.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setName(n)}
                    className={`rounded-xl px-4 py-2.5 text-base font-medium ring-1 ring-inset ${name === n ? 'bg-ink text-sand-100 ring-ink' : 'bg-sand-50 text-ink ring-sand-200'}`}
                  >
                    {name === n && '✓ '}
                    {n}
                  </button>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-stone-500">{t('hkapp.teamHelp')}</p>
          </div>
        )}

        {open ? (
          <RoomDetail room={open} board={board} token={token} name={name} onBack={() => setOpenId(null)} onChanged={load} />
        ) : (
          <>
            {free.length === 0 && waiting.length === 0 && stay.length === 0 && (
              <p className="rounded-2xl bg-white p-4 text-center text-sm text-stone-500 shadow-sm">{t('hkapp.allDone')}</p>
            )}
            {[
              { title: t('hkapp.freeToDo'), help: t('hkapp.freeToDoHelp'), rooms: free },
              { title: t('hkapp.waitingGuest'), help: t('hkapp.waitingGuestHelp'), rooms: waiting },
              { title: t('hkapp.stayovers'), help: null, rooms: stay },
              { title: t('hkapp.others'), help: null, rooms: rest },
            ].map(
              (g) =>
                g.rooms.length > 0 && (
                  <section key={g.title} className="space-y-2">
                    <div className="px-1">
                      <div className="eyebrow">
                        {g.title} · {g.rooms.length}
                      </div>
                      {g.help && <p className="text-xs text-stone-500">{g.help}</p>}
                    </div>
                    {g.rooms.map((r) => (
                      <button key={r.id} onClick={() => setOpenId(r.id)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-start shadow-sm motion-safe:active:scale-[0.99]">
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

function situation(r: Room, t: TFunction) {
  const parts: string[] = []
  if (r.departure) parts.push(t(r.guest_left || r.task?.started_at ? 'hkapp.depLeft' : 'hkapp.depStill'))
  if (r.arrival) parts.push(r.arrival_guests ? t('hkapp.arrivalCount', { count: r.arrival_guests }) : t('hk.arrival'))
  if (parts.length) return parts.join(' · ')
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
  // réclamation : photo et/ou message vocal
  const [photo, setPhoto] = useState<File | null>(null)
  const [voice, setVoice] = useState<VoiceNote | null>(null)
  const [supName, setSupName] = useState(localStorage.getItem('hkSupervisor') ?? '')
  const [pin, setPin] = useState('')
  const [supNote, setSupNote] = useState('')
  // contrôle : message vocal et photos du responsable
  const [supVoiceOpen, setSupVoiceOpen] = useState(false)
  const [supVoice, setSupVoice] = useState<VoiceNote | null>(null)
  const [supPhotos, setSupPhotos] = useState<File[]>([])

  const task = room.task
  const started = !!task?.started_at && task.result !== 'rejected'
  const finished = !!task?.finished_at
  const nameOk = board.team === null ? name.trim().length >= 2 : board.team.includes(name)

  async function run(key: string, fn: () => Promise<{ error: { message: string } | null }>) {
    setBusy(key)
    setMsg(null)
    const { error } = await fn()
    setBusy(null)
    if (error) setMsg(/not on duty/i.test(error.message) ? t('hkapp.notOnDuty') : error.message)
    await onChanged()
    return !error
  }

  async function sendIssue() {
    if (!nameOk) return setMsg(t('hkapp.needName'))
    if (!photo && !voice) return setMsg(t('hkapp.needPhotoOrVoice'))
    setBusy('issue')
    setMsg(null)
    const base = `${board.property_id}/${token}/${room.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    let photoPath: string | null = null
    let audioPath: string | null = null
    if (photo) {
      photoPath = `${base}.jpg`
      const up = await supabase.storage.from('hk-photos').upload(photoPath, await compressImage(photo), { contentType: 'image/jpeg' })
      if (up.error) return setBusy(null), setMsg(up.error.message)
    }
    if (voice) {
      audioPath = `${base}.${voice.ext}`
      const up = await supabase.storage.from('hk-photos').upload(audioPath, voice.blob, { contentType: voice.type })
      if (up.error) return setBusy(null), setMsg(up.error.message)
    }
    const ok = await run('issue', async () =>
      supabase.rpc('hk_report_issue', {
        p_token: token,
        p_room: room.id,
        p_photo_path: photoPath,
        p_audio_path: audioPath,
        p_category: category,
        p_note: note,
        p_name: name,
      }),
    )
    if (ok) {
      setMsg(t('hkapp.sent'))
      setIssueOpen(false)
      setNote('')
      setPhoto(null)
      setVoice(null)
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
    // envoi des médias du contrôle, puis validation / refus
    const base = `${board.property_id}/${token}/${room.id}-ctrl-${Date.now()}`
    const photoPaths: string[] = []
    for (const [i, f] of supPhotos.entries()) {
      const path = `${base}-${i}.jpg`
      const up = await supabase.storage.from('hk-photos').upload(path, await compressImage(f), { contentType: 'image/jpeg' })
      if (up.error) return setBusy(null), setMsg(up.error.message)
      photoPaths.push(path)
    }
    let audioPath: string | null = null
    if (supVoice) {
      audioPath = `${base}.${supVoice.ext}`
      const up = await supabase.storage.from('hk-photos').upload(audioPath, supVoice.blob, { contentType: supVoice.type })
      if (up.error) return setBusy(null), setMsg(up.error.message)
    }
    const done = await run(ok ? 'approve' : 'reject', async () =>
      supabase.rpc('hk_inspect', {
        p_token: token,
        p_room: room.id,
        p_supervisor: supName,
        p_pin: pin,
        p_ok: ok,
        p_note: supNote,
        p_photo_paths: photoPaths,
        p_audio_path: audioPath,
      }),
    )
    setPin('')
    if (done) {
      setSupNote('')
      setSupVoice(null)
      setSupVoiceOpen(false)
      setSupPhotos([])
    }
  }

  const big = 'btn w-full py-4 text-base'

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
            {task.issues > 0 && <li>⚠️ {t('hkapp.issuesCount', { count: task.issues })}</li>}
            {task.result === 'approved' && <li className="font-medium text-emerald-700">✔ {t('hkapp.approvedBy', { name: task.supervisor, time: hhmm(task.inspected_at) })}</li>}
            {task.result === 'rejected' && <li className="font-medium text-red-700">✖ {t('hkapp.rejectedBy', { name: task.supervisor, note: task.note ?? '' })}</li>}
          </ul>
        )}
      </div>

      {msg && <p className="rounded-xl bg-white px-4 py-3 text-center text-sm font-medium shadow-sm">{msg}</p>}

      {/* Départ : la femme de chambre confirme que le client a quitté la chambre */}
      {occupied(room) && (
        <div className="space-y-2 rounded-2xl bg-amber-50 p-4">
          <p className="text-sm text-amber-800">{t('hkapp.guestStillThere')}</p>
          <button
            className={`${big} bg-white text-ink shadow-sm`}
            disabled={!!busy}
            onClick={() => (nameOk ? run('left', async () => supabase.rpc('hk_guest_left', { p_token: token, p_room: room.id, p_name: name })) : setMsg(t('hkapp.needName')))}
          >
            🚪 {t('hkapp.guestLeft')}
          </button>
        </div>
      )}

      {/* Femme de chambre */}
      {!started && !occupied(room) && (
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
          <button className={`${big} bg-white text-red-700 shadow-sm`} onClick={() => setIssueOpen(!issueOpen)}>
            ⚠️ {t('hkapp.reportIssue')}
          </button>
          {issueOpen && <IssueForm
              category={category}
              setCategory={setCategory}
              note={note}
              setNote={setNote}
              photo={photo}
              setPhoto={setPhoto}
              voice={voice}
              setVoice={setVoice}
              busy={busy === 'issue'}
              onSend={sendIssue}
            />}
          <button
            className={`${big} bg-zellige-500 text-white`}
            disabled={!!busy}
            onClick={() => (nameOk ? run('finish', async () => supabase.rpc('hk_finish', { p_token: token, p_room: room.id, p_name: name })) : setMsg(t('hkapp.needName')))}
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
          {issueOpen && <IssueForm
              category={category}
              setCategory={setCategory}
              note={note}
              setNote={setNote}
              photo={photo}
              setPhoto={setPhoto}
              voice={voice}
              setVoice={setVoice}
              busy={busy === 'issue'}
              onSend={sendIssue}
            />}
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
              {/* décrire un problème à la voix, ou le photographier */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  aria-label={t('voice.record')}
                  title={t('voice.record')}
                  onClick={() => setSupVoiceOpen(!supVoiceOpen)}
                  className={`flex h-14 w-14 items-center justify-center rounded-full text-2xl ring-1 transition ring-inset ${supVoiceOpen || supVoice ? 'bg-red-600 text-white ring-red-600' : 'bg-sand-50 ring-sand-200'}`}
                >
                  🎤
                </button>
                <label
                  aria-label={t('hkapp.addPhoto')}
                  title={t('hkapp.addPhoto')}
                  className={`flex h-14 w-14 cursor-pointer items-center justify-center rounded-full text-2xl ring-1 ring-inset ${supPhotos.length ? 'bg-ink text-white ring-ink' : 'bg-sand-50 ring-sand-200'} ${supPhotos.length >= 6 ? 'pointer-events-none opacity-40' : ''}`}
                >
                  📷
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? [])
                      setSupPhotos((cur) => [...cur, ...files].slice(0, 6))
                      e.target.value = ''
                    }}
                  />
                </label>
                <span className="text-xs text-stone-500">{t('hkapp.ctrlMediaHelp')}</span>
              </div>
              {(supVoiceOpen || supVoice) && <VoiceRecorder value={supVoice} onChange={setSupVoice} disabled={!!busy} />}
              {supPhotos.length > 0 && <PhotoStrip files={supPhotos} onRemove={(i) => setSupPhotos((cur) => cur.filter((_, j) => j !== i))} />}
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
  photo,
  setPhoto,
  voice,
  setVoice,
  busy,
  onSend,
}: {
  category: (typeof ISSUES)[number]
  setCategory: (c: (typeof ISSUES)[number]) => void
  note: string
  setNote: (s: string) => void
  photo: File | null
  setPhoto: (f: File | null) => void
  voice: VoiceNote | null
  setVoice: (v: VoiceNote | null) => void
  busy: boolean
  onSend: () => void
}) {
  const { t } = useTranslation()
  const preview = photo ? URL.createObjectURL(photo) : null
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview])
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

      {/* décrire le problème : à la voix (le plus simple) ou par écrit */}
      <div className="label">{t('hkapp.describe')}</div>
      <VoiceRecorder value={voice} onChange={setVoice} disabled={busy} />
      <textarea className="input text-base" rows={2} maxLength={500} placeholder={t('hkapp.issueNote')} value={note} onChange={(e) => setNote(e.target.value)} />

      {photo && preview ? (
        <div className="flex items-center gap-3 rounded-xl bg-white p-2">
          <img src={preview} alt="" className="h-16 w-16 rounded-lg object-cover" />
          <button type="button" className="text-sm text-red-700 underline" onClick={() => setPhoto(null)} disabled={busy}>
            🗑 {t('hkapp.removePhoto')}
          </button>
        </div>
      ) : (
        <label className="btn w-full cursor-pointer bg-white py-4 text-base text-ink shadow-sm">
          📷 {t('hkapp.addPhoto')}
          <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && setPhoto(e.target.files[0])} />
        </label>
      )}

      <button type="button" className="btn w-full bg-red-600 py-4 text-base text-white" disabled={busy || (!photo && !voice)} onClick={onSend}>
        {busy ? t('hkapp.uploading') : t('hkapp.sendIssue')}
      </button>
    </div>
  )
}

/** Vignettes des photos choisies, avec suppression */
function PhotoStrip({ files, onRemove }: { files: File[]; onRemove: (i: number) => void }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])
  return (
    <div className="flex flex-wrap gap-2">
      {urls.map((u, i) => (
        <div key={u} className="relative">
          <img src={u} alt="" className="h-16 w-16 rounded-lg object-cover" />
          <button type="button" onClick={() => onRemove(i)} className="absolute -end-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-xs text-white" aria-label="×">
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
