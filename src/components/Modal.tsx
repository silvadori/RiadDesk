import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react'

// Fenêtres modales natives (<dialog> + showModal) : focus piégé, page dessous inerte, Échap ferme,
// clic sur le fond ferme (closedby="any", avec repli pour Safari).
const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype

/** Cadre par défaut : centré, marge de 1 rem autour, fond assombri */
const DIALOG_FRAME = 'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto backdrop:bg-ink/40'

/**
 * Brique commune : la fenêtre s'ouvre au montage. Échap ou clic sur le fond appellent onClose ;
 * le parent la ferme en ne l'affichant plus. `className` = style du panneau (fond, padding, largeur max…).
 */
export function Dialog({
  onClose,
  className = '',
  labelledBy,
  label,
  dismissible = true,
  frame = DIALOG_FRAME,
  children,
}: {
  onClose: () => void
  className?: string
  labelledBy?: string
  label?: string
  /** false : le clic sur le fond ne ferme pas (Échap reste possible) */
  dismissible?: boolean
  /** taille, position et fond derrière la fenêtre (remplace le cadre par défaut, sans conflit de classes) */
  frame?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // on garde la dernière fonction de fermeture sans rouvrir la fenêtre à chaque rendu
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    // unmounting : fermeture par le parent ; asked : onClose déjà demandé (évite un double appel)
    let unmounting = false
    let asked = false
    const ask = () => {
      if (unmounting || asked) return
      asked = true
      closeRef.current()
    }
    // la fenêtre reste affichée tant que le parent la monte : on demande au parent de la retirer
    const onCancel = (e: Event) => {
      e.preventDefault()
      ask()
    }
    // l'événement close arrive en différé : s'il arrive alors que la fenêtre a été rouverte
    // (double montage de React en développement), on l'ignore
    const onDialogClose = () => !dialog.open && ask()
    dialog.addEventListener('cancel', onCancel)
    dialog.addEventListener('close', onDialogClose)
    return () => {
      unmounting = true
      dialog.removeEventListener('cancel', onCancel)
      dialog.removeEventListener('close', onDialogClose)
      if (dialog.open) dialog.close()
    }
  }, [])

  // Repli « clic sur le fond » pour les navigateurs sans closedby (Safari)
  function onClick(e: MouseEvent<HTMLDialogElement>) {
    if (!dismissible || supportsClosedBy || e.target !== e.currentTarget) return
    const r = e.currentTarget.getBoundingClientRect()
    const inside = r.top <= e.clientY && e.clientY <= r.bottom && r.left <= e.clientX && e.clientX <= r.right
    if (!inside) closeRef.current()
  }

  return (
    <dialog
      ref={ref}
      {...{ closedby: dismissible ? 'any' : 'closerequest' }}
      aria-labelledby={labelledBy}
      aria-label={label}
      onClick={onClick}
      className={`${frame} text-ink ${className}`}
    >
      {children}
    </dialog>
  )
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId()
  return (
    <Dialog
      onClose={onClose}
      labelledBy={titleId}
      // téléphone : feuille qui monte du bas ; ordinateur : fenêtre centrée
      frame="mx-auto mt-auto mb-0 max-h-[92dvh] w-full max-w-none overflow-y-auto backdrop:bg-black/40 sm:m-auto sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)] sm:max-w-2xl"
      className="rounded-t-3xl bg-white px-5 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl sm:p-6"
    >
      <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-sand-200 sm:hidden" />
      <div className="sticky -top-3 z-10 -mx-5 mb-4 flex items-center justify-between bg-white px-5 py-1 sm:-top-6 sm:mx-0 sm:px-0 sm:py-0">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <button type="button" onClick={onClose} className="text-2xl leading-none text-stone-400 hover:text-stone-700" aria-label="close">
          ×
        </button>
      </div>
      {children}
    </Dialog>
  )
}
