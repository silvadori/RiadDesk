/**
 * Boîtes de dialogue RiadDesk (remplacent window.confirm / window.prompt,
 * bloqués dans certaines fenêtres intégrées et peu esthétiques ailleurs).
 *
 *   if (!(await confirmDialog('Supprimer ?', { danger: true }))) return
 *   const note = await promptDialog('Note', 'valeur par défaut')   // null si annulé
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { Dialog } from '../components/Modal'
import { useTranslation } from 'react-i18next'

interface Request {
  kind: 'confirm' | 'prompt'
  message: string
  defaultValue?: string
  danger?: boolean
  okLabel?: string
  inputType?: 'text' | 'number' | 'date'
  resolve: (value: string | boolean | null) => void
}

let current: Request | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

function open(req: Omit<Request, 'resolve'>) {
  return new Promise<string | boolean | null>((resolve) => {
    // une seule boîte à la fois : la précédente est annulée
    current?.resolve(current.kind === 'confirm' ? false : null)
    current = { ...req, resolve }
    emit()
  })
}

export function confirmDialog(message: string, opts: { danger?: boolean; okLabel?: string } = {}) {
  return open({ kind: 'confirm', message, ...opts }) as Promise<boolean>
}

export function promptDialog(message: string, defaultValue = '', opts: { okLabel?: string; inputType?: 'text' | 'number' | 'date' } = {}) {
  return open({ kind: 'prompt', message, defaultValue, ...opts }) as Promise<string | null>
}

function close(value: string | boolean | null) {
  const req = current
  current = null
  emit()
  req?.resolve(value)
}

/** À monter une fois à la racine de l'app */
export function DialogHost() {
  const { t } = useTranslation()
  const req = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
  const [value, setValue] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const okBtn = useRef<HTMLButtonElement>(null)
  const msgId = useId()

  useEffect(() => {
    if (!req) return
    setValue(req.defaultValue ?? '')
    setTimeout(() => (req.kind === 'prompt' ? input.current?.select() : okBtn.current?.focus()), 30)
  }, [req])

  if (!req) return null
  const cancel = () => close(req.kind === 'confirm' ? false : null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    close(req.kind === 'confirm' ? true : value)
  }

  return (
    // Échap et clic sur le fond = Annuler
    <Dialog onClose={cancel} labelledBy={msgId} className="max-w-md rounded-2xl bg-white p-6 shadow-2xl backdrop:backdrop-blur-sm">
      <form onSubmit={submit} className="space-y-4">
        <p id={msgId} className="text-base whitespace-pre-line text-ink">{req.message}</p>
        {req.kind === 'prompt' && (
          <input ref={input} className="input" type={req.inputType ?? 'text'} value={value} onChange={(e) => setValue(e.target.value)} />
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost px-4 py-2" onClick={cancel}>
            {t('common.cancel')}
          </button>
          <button
            ref={okBtn}
            className={`btn px-4 py-2 text-white ${req.danger ? 'bg-red-600 hover:bg-red-700' : 'bg-zellige-500 hover:bg-zellige-700'}`}
          >
            {req.okLabel ?? t('common.ok')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
