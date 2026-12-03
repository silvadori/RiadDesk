import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { supabase } from '../lib/supabase'
import { Dialog } from './Modal'

type Crop = { x: number; y: number; w: number; h: number } // fractions 0..1 de l'image affichée

/**
 * Visionneuse de pièce d'identité : pivoter par quarts de tour et recadrer
 * (coins déplaçables). L'image corrigée remplace l'originale dans le bucket.
 */
export function IdPhotoEditor({
  path,
  onClose,
  onSaved,
}: {
  path: string
  onClose: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const [url, setUrl] = useState<string | null>(null)
  const [rotation, setRotation] = useState(0)
  const [crop, setCrop] = useState<Crop>({ x: 0, y: 0, w: 1, h: 1 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ corner: string; startX: number; startY: number; crop: Crop } | null>(null)

  useEffect(() => {
    let cancelled = false
    supabase.storage
      .from('guest-ids')
      .createSignedUrl(path, 3600)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(error.message)
        else setUrl(data.signedUrl)
      })
    return () => {
      cancelled = true
    }
  }, [path])

  const onPointerDown = (corner: string) => (e: RPointerEvent) => {
    e.preventDefault()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    dragRef.current = { corner, startX: e.clientX, startY: e.clientY, crop: { ...crop } }
  }

  const onPointerMove = (e: RPointerEvent) => {
    const d = dragRef.current
    const box = boxRef.current
    if (!d || !box) return
    const rect = box.getBoundingClientRect()
    const dx = (e.clientX - d.startX) / rect.width
    const dy = (e.clientY - d.startY) / rect.height
    const c = { ...d.crop }
    if (d.corner.includes('l')) {
      const nx = Math.min(Math.max(c.x + dx, 0), c.x + c.w - 0.1)
      c.w -= nx - c.x
      c.x = nx
    }
    if (d.corner.includes('r')) c.w = Math.min(Math.max(c.w + dx, 0.1), 1 - c.x)
    if (d.corner.includes('t')) {
      const ny = Math.min(Math.max(c.y + dy, 0), c.y + c.h - 0.1)
      c.h -= ny - c.y
      c.y = ny
    }
    if (d.corner.includes('b')) c.h = Math.min(Math.max(c.h + dy, 0.1), 1 - c.y)
    setCrop(c)
  }

  const apply = async () => {
    if (!url) return
    setBusy(true)
    setError(null)
    try {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve()
        img.onerror = () => reject(new Error('load'))
        img.src = url
      })
      const rot = ((rotation % 360) + 360) % 360
      const swap = rot === 90 || rot === 270
      const canvas = document.createElement('canvas')
      canvas.width = swap ? img.naturalHeight : img.naturalWidth
      canvas.height = swap ? img.naturalWidth : img.naturalHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('canvas')
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((rot * Math.PI) / 180)
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2)

      // recadrage : les fractions portent sur l'image affichée (après rotation)
      const out = document.createElement('canvas')
      out.width = Math.max(1, Math.round(canvas.width * crop.w))
      out.height = Math.max(1, Math.round(canvas.height * crop.h))
      const octx = out.getContext('2d')
      if (!octx) throw new Error('canvas')
      octx.drawImage(
        canvas,
        canvas.width * crop.x,
        canvas.height * crop.y,
        out.width,
        out.height,
        0,
        0,
        out.width,
        out.height,
      )
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/jpeg', 0.9))
      if (!blob) throw new Error('blob')
      const up = await supabase.storage.from('guest-ids').upload(path, blob, { upsert: true, contentType: 'image/jpeg' })
      if (up.error) throw new Error(up.error.message)
      onSaved()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'error')
    }
    setBusy(false)
  }

  const cornerBtn = (corner: string, cls: string) => {
    const left = corner.includes('l') ? crop.x : crop.x + crop.w
    const top = corner.includes('t') ? crop.y : crop.y + crop.h
    return (
      <div
        className={`absolute h-6 w-6 touch-none rounded-full border-2 border-white bg-brand-500 shadow ${cls}`}
        style={{ left: `calc(${left * 100}% - 12px)`, top: `calc(${top * 100}% - 12px)` }}
        onPointerDown={onPointerDown(corner)}
        onPointerMove={onPointerMove}
        onPointerUp={() => (dragRef.current = null)}
      />
    )
  }

  return (
    <Dialog onClose={onClose} className="rounded-2xl bg-white p-4 shadow-xl sm:max-w-lg" label={t('police.viewPhoto')}>
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="me-auto font-medium text-ink">{t('police.viewPhoto')}</h3>
          <button className="btn-ghost" onClick={() => setRotation((r) => r - 90)}>
            ⟲ {t('police.rotateLeft')}
          </button>
          <button className="btn-ghost" onClick={() => setRotation((r) => r + 90)}>
            ⟳ {t('police.rotateRight')}
          </button>
          <button className="text-stone-400 hover:text-ink" onClick={onClose} aria-label={t('police.closePhoto')}>
            ✕
          </button>
        </div>
        <p className="text-xs text-stone-500">{t('police.cropHint')}</p>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-red-200">{error}</p>}
        {url ? (
          <div ref={boxRef} className="relative mx-auto w-fit max-w-full select-none overflow-hidden rounded-xl bg-stone-100">
            <img
              src={url}
              alt=""
              draggable={false}
              className="max-h-[55dvh] w-auto max-w-full"
              style={{ transform: `rotate(${rotation}deg)` }}
            />
            <div
              className="pointer-events-none absolute border-2 border-brand-500 bg-brand-500/10"
              style={{
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.w * 100}%`,
                height: `${crop.h * 100}%`,
              }}
            />
            {cornerBtn('tl', 'cursor-nwse-resize')}
            {cornerBtn('tr', 'cursor-nesw-resize')}
            {cornerBtn('bl', 'cursor-nesw-resize')}
            {cornerBtn('br', 'cursor-nwse-resize')}
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-stone-400">{t('common.loading')}</p>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            {t('police.closePhoto')}
          </button>
          <button className="btn-primary" onClick={apply} disabled={busy || !url}>
            {t('police.applyCrop')}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
