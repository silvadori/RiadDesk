import type { ReactNode } from 'react'

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:overflow-y-auto sm:p-4" onClick={onClose}>
      {/* téléphone : feuille qui monte du bas ; ordinateur : fenêtre centrée */}
      <div
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-3xl bg-white px-5 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-xl sm:max-h-none sm:overflow-visible sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-sand-200 sm:hidden" />
        <div className="sticky -top-3 z-10 -mx-5 mb-4 flex items-center justify-between bg-white px-5 py-1 sm:static sm:mx-0 sm:px-0 sm:py-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="text-2xl leading-none text-stone-400 hover:text-stone-700" aria-label="close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
