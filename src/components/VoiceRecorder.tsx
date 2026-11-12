import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

export interface VoiceNote {
  blob: Blob
  /** type MIME sans les codecs (ex. audio/webm, audio/mp4) */
  type: string
  ext: string
  seconds: number
}

const MAX_SECONDS = 120

/** Format d'enregistrement accepté par le navigateur (Android : webm, iPhone : mp4) */
function pickFormat() {
  const candidates = [
    { mime: 'audio/webm;codecs=opus', type: 'audio/webm', ext: 'webm' },
    { mime: 'audio/webm', type: 'audio/webm', ext: 'webm' },
    { mime: 'audio/mp4', type: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/ogg;codecs=opus', type: 'audio/ogg', ext: 'ogg' },
  ]
  return candidates.find((c) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mime)) ?? null
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** Message vocal : enregistrer, réécouter, supprimer (2 minutes maximum) */
export function VoiceRecorder({ value, onChange, disabled }: { value: VoiceNote | null; onChange: (v: VoiceNote | null) => void; disabled?: boolean }) {
  const { t } = useTranslation()
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const timer = useRef<number | null>(null)
  const url = value ? URL.createObjectURL(value.blob) : null

  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url])
  useEffect(
    () => () => {
      // quitter la page pendant l'enregistrement : on coupe le micro
      if (timer.current) window.clearInterval(timer.current)
      recorder.current?.stream.getTracks().forEach((tr) => tr.stop())
    },
    [],
  )

  async function start() {
    setError(null)
    const fmt = pickFormat()
    if (!fmt || !navigator.mediaDevices?.getUserMedia) return setError(t('voice.unsupported'))
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      return setError(t('voice.denied'))
    }
    const rec = new MediaRecorder(stream, { mimeType: fmt.mime })
    const chunks: Blob[] = []
    const startedAt = Date.now()
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    rec.onstop = () => {
      stream.getTracks().forEach((tr) => tr.stop())
      if (timer.current) window.clearInterval(timer.current)
      setRecording(false)
      const secs = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
      onChange({ blob: new Blob(chunks, { type: fmt.type }), type: fmt.type, ext: fmt.ext, seconds: secs })
    }
    recorder.current = rec
    rec.start()
    setRecording(true)
    setSeconds(0)
    timer.current = window.setInterval(() => {
      setSeconds((s) => {
        if (s + 1 >= MAX_SECONDS) rec.state === 'recording' && rec.stop()
        return s + 1
      })
    }, 1000)
  }

  const stop = () => recorder.current?.state === 'recording' && recorder.current.stop()

  if (value && url)
    return (
      <div className="space-y-2 rounded-xl bg-white p-3">
        <div className="text-xs font-medium text-stone-500">🎤 {t('voice.recorded', { duration: mmss(value.seconds) })}</div>
        <audio src={url} controls className="w-full" />
        <button type="button" className="text-sm text-red-700 underline" onClick={() => onChange(null)} disabled={disabled}>
          🗑 {t('voice.delete')}
        </button>
      </div>
    )

  return (
    <div className="space-y-1">
      {recording ? (
        <button type="button" onClick={stop} className="flex w-full items-center justify-center gap-3 rounded-2xl bg-red-600 py-4 text-base font-semibold text-white">
          <span className="h-3 w-3 motion-safe:animate-pulse rounded-full bg-white" />
          {t('voice.stop')} · {mmss(seconds)} / {mmss(MAX_SECONDS)}
        </button>
      ) : (
        <button
          type="button"
          onClick={start}
          disabled={disabled}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-4 text-base font-semibold text-red-700 shadow-sm disabled:opacity-50"
        >
          🎤 {t('voice.record')}
        </button>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  )
}
