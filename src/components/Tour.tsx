import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import type { Module } from '../lib/access'
import { Dialog } from './Modal'

/**
 * Tutoriel de première utilisation : quelques écrans qui présentent RiadDesk,
 * adaptés au rôle (on ne montre que les modules auxquels la personne a accès).
 * Vu une fois par compte (mémorisé dans le profil, donc aussi sur un autre appareil).
 */

const TOUR_VERSION = 1
const OPEN_EVENT = 'riaddesk:tour'
const localKey = (uid: string) => `riaddesk.tour.v${TOUR_VERSION}.${uid}`

/** Rouvrir le tutoriel depuis n'importe où (page Aide, menu) */
export const openTour = () => window.dispatchEvent(new Event(OPEN_EVENT))

type Step = { key: string; module?: Module; ownerOnly?: boolean; to?: string; art: ReactNode }

const STEPS: Step[] = [
  { key: 'welcome', art: <WelcomeArt /> },
  { key: 'planning', module: 'planning', to: '/planning', art: <PlanningArt /> },
  { key: 'messages', module: 'messages', to: '/messages', art: <MessagesArt /> },
  { key: 'housekeeping', module: 'housekeeping', to: '/housekeeping', art: <HousekeepingArt /> },
  { key: 'maintenance', module: 'maintenance', to: '/maintenance', art: <MaintenanceArt /> },
  { key: 'cash', module: 'cash', to: '/cash', art: <CashArt /> },
  { key: 'staff', module: 'staff', to: '/staff', art: <StaffArt /> },
  { key: 'grow', module: 'reviews', to: '/reviews', art: <GrowArt /> },
  { key: 'team', ownerOnly: true, to: '/settings?tab=team', art: <TeamArt /> },
  { key: 'mobile', art: <MobileArt /> },
  { key: 'done', art: <DoneArt /> },
]

export function Tour() {
  const { t } = useTranslation()
  const { session, can, isOwner, accessReady, property } = useApp()
  const navigate = useNavigate()
  const uid = session?.user.id
  const [open, setOpen] = useState(false)
  const [i, setI] = useState(0)
  const touch = useRef<number | null>(null)

  const steps = useMemo(() => STEPS.filter((s) => (s.ownerOnly ? isOwner : s.module ? can(s.module) : true)), [can, isOwner])
  const step = steps[Math.min(i, steps.length - 1)]
  const last = i >= steps.length - 1
  const name = ((session?.user.user_metadata?.full_name as string | undefined)?.trim() || '').split(' ')[0]

  // première connexion : ouverture automatique
  useEffect(() => {
    if (!uid || !accessReady || !property) return
    const seen = Number(session?.user.user_metadata?.tour_version ?? 0) >= TOUR_VERSION || localStorage.getItem(localKey(uid))
    if (!seen) {
      const id = setTimeout(() => setOpen(true), 600)
      return () => clearTimeout(id)
    }
  }, [uid, accessReady, property, session])

  // réouverture à la demande
  useEffect(() => {
    const on = () => {
      setI(0)
      setOpen(true)
    }
    window.addEventListener(OPEN_EVENT, on)
    return () => window.removeEventListener(OPEN_EVENT, on)
  }, [])

  const close = () => {
    setOpen(false)
    if (!uid) return
    localStorage.setItem(localKey(uid), '1')
    if (Number(session?.user.user_metadata?.tour_version ?? 0) < TOUR_VERSION) supabase.auth.updateUser({ data: { tour_version: TOUR_VERSION } })
  }
  const next = () => (last ? close() : setI((v) => v + 1))
  const prev = () => setI((v) => Math.max(0, v - 1))

  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      const rtl = document.documentElement.dir === 'rtl'
      if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) next()
      if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) prev()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', onKey)
    }
  })

  if (!open || !step) return null
  const rtl = document.documentElement.dir === 'rtl'
  const bullets = t(`tour.${step.key}.points`, { returnObjects: true, defaultValue: [] }) as string[]

  return (
    // Échap = « Passer » ; le clic sur le fond ne ferme pas le tutoriel
    <Dialog
      onClose={close}
      dismissible={false}
      label={t('tour.replay')}
      frame="mx-auto mt-auto mb-0 w-full max-w-lg overflow-visible backdrop:bg-ink/50 backdrop:backdrop-blur-[2px] sm:m-auto print:hidden"
      className="bg-transparent"
    >
      <div
        className="flex max-h-[100dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[92vh] sm:rounded-3xl"
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touch.current == null) return
          const dx = e.changedTouches[0].clientX - touch.current
          touch.current = null
          if (Math.abs(dx) < 50) return
          if (dx < 0 !== rtl) next()
          else prev()
        }}
      >
        {/* illustration */}
        <div className="relative flex h-52 shrink-0 items-center justify-center overflow-hidden bg-gradient-to-br from-sand-100 via-sand-50 to-brand-50 sm:h-56">
          <div className="pointer-events-none absolute -top-10 -end-10 h-40 w-40 rounded-full bg-brand-100/60" />
          <div className="pointer-events-none absolute -bottom-12 -start-8 h-36 w-36 rounded-full bg-zellige-50/70" />
          <div key={step.key} className="relative motion-safe:animate-[tourIn_.35s_ease-out]">
            {step.art}
          </div>
          <button
            onClick={close}
            className="absolute top-3 end-3 rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-stone-600 backdrop-blur hover:bg-white"
          >
            {t('tour.skip')}
          </button>
        </div>

        {/* texte */}
        <div key={`txt-${step.key}`} className="min-h-[17rem] flex-1 overflow-y-auto px-6 pt-5 pb-2 motion-safe:animate-[tourIn_.35s_ease-out]">
          <div className="eyebrow mb-1 text-brand-600">
            {i + 1} / {steps.length}
          </div>
          <h2 className="font-display text-2xl leading-tight font-semibold text-ink">
            {t(`tour.${step.key}.title`, { name: name ? `${rtl ? '، ' : ', '}${name}` : '', riad: property?.name ?? '' })}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-stone-600">{t(`tour.${step.key}.body`, { name, riad: property?.name ?? '' })}</p>
          {bullets.length > 0 && (
            <ul className="mt-3 space-y-2">
              {bullets.map((b) => (
                <li key={b} className="flex gap-2.5 text-sm text-stone-700">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zellige-50 text-[11px] text-zellige-700">✓</span>
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          )}
          {step.to && (
            <button
              className="mt-4 text-sm font-medium text-brand-600 hover:underline"
              onClick={() => {
                close()
                navigate(step.to!)
              }}
            >
              {t('tour.open')} {rtl ? '←' : '→'}
            </button>
          )}
        </div>

        {/* navigation */}
        <div className="shrink-0 border-t border-sand-100 px-6 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <div className="mb-4 flex justify-center gap-1.5">
            {steps.map((s, k) => (
              <button
                key={s.key}
                aria-label={`${k + 1}`}
                onClick={() => setI(k)}
                className={`h-1.5 rounded-full transition-all ${k === i ? 'w-6 bg-ink' : k < i ? 'w-1.5 bg-stone-400' : 'w-1.5 bg-sand-200'}`}
              />
            ))}
          </div>
          <div className="flex gap-3">
            {i > 0 && (
              <button className="btn-ghost flex-1 py-3" onClick={prev}>
                {t('tour.prev')}
              </button>
            )}
            <button className="btn-primary flex-[2] py-3 text-[15px]" onClick={next}>
              {i === 0 ? t('tour.start') : last ? t('tour.finish') : t('tour.next')}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

/* ---------- illustrations (maquettes légères en CSS) ---------- */

function useArt() {
  const { t } = useTranslation()
  return (k: string) => t(`tour.art.${k}`)
}

function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-white p-3 shadow-lg ring-1 ring-sand-200/70 ${className}`}>{children}</div>
}

function WelcomeArt() {
  return (
    <div className="flex flex-col items-center gap-3">
      <svg viewBox="0 0 32 32" className="h-20 w-20 drop-shadow-lg" fill="none" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-ink" />
        <g stroke="currentColor" className="text-sand-100" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" transform="translate(4 4)">
          <rect x="4" y="2" width="16" height="20" rx="2" />
          <path d="M10 22v-6.57M14 15.43V22M15 16a5 5 0 0 0-6 0" />
          <path d="M8 7h.01M12 7h.01M16 7h.01M8 11h.01M12 11h.01M16 11h.01" />
        </g>
      </svg>
      <div className="font-display text-2xl font-semibold text-ink" dir="ltr">
        Riad<span className="font-normal opacity-80">Desk</span>
      </div>
    </div>
  )
}

function PlanningArt() {
  const bars = [
    ['bg-blue-700', 'ms-0 w-24'],
    ['bg-emerald-600', 'ms-10 w-28'],
    ['bg-rose-500', 'ms-4 w-16'],
    ['bg-blue-700', 'ms-16 w-20'],
  ]
  return (
    <Panel className="w-64">
      <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[9px] text-stone-400" dir="ltr">
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, k) => (
          <span key={k}>{d}</span>
        ))}
      </div>
      <div className="space-y-1.5" dir="ltr">
        {bars.map(([c, w], k) => (
          <div key={k} className="h-4 rounded bg-sand-50">
            <div className={`h-4 rounded ${c} ${w}`} />
          </div>
        ))}
      </div>
    </Panel>
  )
}

function MessagesArt() {
  const a = useArt()
  return (
    <div className="w-60 space-y-2">
      <div className="ms-auto w-44 rounded-2xl rounded-ee-sm bg-[#dcf8c6] px-3 py-2 text-[11px] text-stone-700 shadow">{a('welcomeMsg')}</div>
      <div className="w-36 rounded-2xl rounded-es-sm bg-white px-3 py-2 text-[11px] text-stone-700 shadow">{a('thanks')}</div>
      <div className="ms-auto flex w-24 items-center justify-center gap-1 rounded-full bg-[#25D366] py-1 text-[10px] font-semibold text-white shadow">
        WhatsApp
      </div>
    </div>
  )
}

function HousekeepingArt() {
  const rooms = [
    ['Hirondelle', 'bg-emerald-100 text-emerald-800', '✓'],
    ['Calopsite', 'bg-amber-100 text-amber-800', '…'],
    ['Cannarie', 'bg-rose-100 text-rose-800', '!'],
    ['Moineau', 'bg-emerald-100 text-emerald-800', '✓'],
  ]
  return (
    <Panel className="grid w-60 grid-cols-2 gap-2">
      {rooms.map(([n, c, s]) => (
        <div key={n} className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-[11px] font-medium ${c}`}>
          {n}
          <span>{s}</span>
        </div>
      ))}
    </Panel>
  )
}

function MaintenanceArt() {
  const a = useArt()
  return (
    <Panel className="w-60">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-rose-100 text-sm">🔧</span>
        <div className="min-w-0 flex-1">
          <div className="text-[12px] font-semibold text-ink">{a('leak')}</div>
          <div className="text-[10px] text-stone-500">{a('declared')}</div>
        </div>
      </div>
      <div className="mt-2 flex gap-1.5 text-[10px]">
        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-rose-700">{a('todo')}</span>
        <span className="rounded-full bg-sand-100 px-2 py-0.5 text-stone-600">{a('doing')}</span>
        <span className="rounded-full bg-sand-100 px-2 py-0.5 text-stone-600">{a('fixed')}</span>
      </div>
    </Panel>
  )
}

function CashArt() {
  const a = useArt()
  return (
    <Panel className="w-60 space-y-1.5 text-[12px]">
      {[
        [a('tax'), '+ 120'],
        [a('dinner'), '+ 450'],
        [a('market'), '− 230'],
      ].map(([l, v]) => (
        <div key={l} className="flex justify-between">
          <span className="text-stone-600">{l}</span>
          <span className={`font-semibold tabular-nums ${v.startsWith('−') ? 'text-rose-600' : 'text-emerald-700'}`} dir="ltr">
            {v} MAD
          </span>
        </div>
      ))}
      <div className="flex justify-between border-t border-sand-100 pt-1.5 font-semibold">
        <span>{a('balance')}</span>
        <span className="tabular-nums" dir="ltr">
          340 MAD
        </span>
      </div>
    </Panel>
  )
}

function StaffArt() {
  return (
    <Panel className="w-60 space-y-2 text-[12px]">
      {[
        ['Fatiha', '08:02', 'bg-emerald-500'],
        ['Ismail', '09:15', 'bg-amber-500'],
        ['Youssef', '—', 'bg-sand-200'],
      ].map(([n, h, c]) => (
        <div key={n} className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${c}`} />
          <span className="flex-1 text-ink">{n}</span>
          <span className="tabular-nums text-stone-500">⏱️ {h}</span>
        </div>
      ))}
    </Panel>
  )
}

function GrowArt() {
  const a = useArt()
  return (
    <Panel className="w-60 text-center">
      <div className="text-xl tracking-wider text-amber-400">★★★★★</div>
      <div className="mt-1 text-[11px] text-stone-600">« {a('review')} »</div>
      <div className="mt-2 flex justify-center gap-1.5 text-[10px]">
        <span className="rounded-full bg-brand-100 px-2 py-0.5 text-brand-700">{a('hammam')}</span>
        <span className="rounded-full bg-brand-100 px-2 py-0.5 text-brand-700">{a('shuttle')}</span>
        <span className="rounded-full bg-brand-100 px-2 py-0.5 text-brand-700">{a('dinner2')}</span>
      </div>
    </Panel>
  )
}

function TeamArt() {
  return (
    <div className="flex -space-x-3 rtl:space-x-reverse">
      {[
        ['G', 'bg-ink'],
        ['R', 'bg-zellige-500'],
        ['M', 'bg-brand-500'],
        ['C', 'bg-amber-500'],
      ].map(([l, c]) => (
        <span key={l} className={`flex h-14 w-14 items-center justify-center rounded-full text-lg font-semibold text-white ring-4 ring-sand-50 ${c}`}>
          {l}
        </span>
      ))}
    </div>
  )
}

function MobileArt() {
  return (
    <div className="h-44 w-24 rounded-[1.4rem] bg-ink p-1.5 shadow-xl">
      <div className="flex h-full flex-col rounded-[1.1rem] bg-sand-50 p-2">
        <div className="mb-2 h-2 w-10 rounded bg-ink/80" />
        <div className="mb-1.5 h-8 rounded-lg bg-white shadow-sm" />
        <div className="mb-1.5 h-8 rounded-lg bg-white shadow-sm" />
        <div className="h-8 rounded-lg bg-white shadow-sm" />
        <div className="mt-auto flex justify-around">
          {[0, 1, 2, 3].map((k) => (
            <span key={k} className={`h-1.5 w-1.5 rounded-full ${k === 0 ? 'bg-ink' : 'bg-stone-300'}`} />
          ))}
        </div>
      </div>
    </div>
  )
}

function DoneArt() {
  return <div className="flex h-24 w-24 items-center justify-center rounded-full bg-zellige-500 text-5xl text-white shadow-xl">✓</div>
}
