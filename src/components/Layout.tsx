import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { homePath, PATH_MODULE } from '../lib/access'
import { useApp } from '../lib/AppContext'
import { supabase } from '../lib/supabase'
import { disablePush } from '../lib/desktopNotify'
import { CookiesModal } from './CookiesModal'
import { OtaStatus } from './OtaStatus'
import { StaysCard } from './StaysCard'
import { NotificationBell } from './Notifications'
import { Tour, openTour } from './Tour'
import { DesktopPrompt } from './DesktopPrompt'
import { InstallApp } from './InstallApp'

type Item = { to: string; key: string; icon: string; pro?: boolean }

const sections: { key: string; items: Item[] }[] = [
  {
    key: 'sectionDaily',
    items: [
      { to: '/', key: 'dashboard', icon: 'M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10' },
      { to: '/planning', key: 'planning', icon: 'M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1z' },
      { to: '/reservations', key: 'reservations', icon: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01' },
      { to: '/attribution', key: 'attribution', icon: 'M9 11l3 3L22 4M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11' },
      { to: '/stdn', key: 'stdn', icon: 'M4 21h16M6 21V10M10 21V10M14 21V10M18 21V10M3 10l9-6 9 6H3z' },
      { to: '/messages', key: 'messages', icon: 'M4 5h16v11H8l-4 4V5z' },
      { to: '/guidebook', key: 'guidebook', icon: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2V5zM4 19a2 2 0 002 2h13M9 7h6M9 11h6' },
    ],
  },
  {
    key: 'sectionManage',
    items: [
      { to: '/cash', key: 'cash', icon: 'M3 7h18v10H3zM7 12h.01M17 12h.01M12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z' },
      { to: '/housekeeping', key: 'housekeeping', icon: 'M5 21h14M12 3v10M8 13h8l1 8H7l1-8z' },
      { to: '/maintenance', key: 'maintenance', icon: 'M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5z' },
      { to: '/stock', key: 'stock', icon: 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10' },
      { to: '/accounting', key: 'accounting', icon: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6' },
      { to: '/staff', key: 'staff', icon: 'M16 19v-1a4 4 0 00-8 0v1M12 11a3 3 0 100-6 3 3 0 000 6zM20 19v-1a3 3 0 00-2-2.8M17 5.2a3 3 0 010 5.6' },
      { to: '/rooms', key: 'rooms', icon: 'M3 18v-6a2 2 0 012-2h14a2 2 0 012 2v6M3 18h18M3 14h18M7 10V7a1 1 0 011-1h3a1 1 0 011 1v3' },
    ],
  },
  {
    key: 'sectionGrow',
    items: [
      { to: '/services', key: 'services', icon: 'M12 3l2.5 5 5.5.8-4 3.9.9 5.5L12 15.6 7.1 18.2l.9-5.5-4-3.9 5.5-.8z' },
      { to: '/reviews', key: 'reviews', icon: 'M4 5h16v11H9l-5 4V5zM12 7.5l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z' },
      { to: '/pricing', key: 'pricing', pro: true, icon: 'M3 17l6-6 4 4 8-8M15 7h6v6' },
      {
        to: '/website',
        key: 'website',
        pro: true,
        icon: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z',
      },
      { to: '/stats', key: 'stats', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
      { to: '/reports', key: 'reports', icon: 'M7 3h7l5 5v13H7zM14 3v5h5M10 17v-3M13 17v-5M16 17v-2' },
    ],
  },
]

function Icon({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-[18px] w-[18px] shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={d} />
    </svg>
  )
}

export function Logo({ className = '' }: { className?: string }) {
  // Marque Riadivo : arche marocaine dorée sur vert profond
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden>
      <rect width="64" height="64" rx="14" fill="#093a2e" />
      <path d="M14 50 V30 C14 19 21 12 32 8 C43 12 50 19 50 30 V50" stroke="#d9a441" strokeWidth="4" strokeLinecap="round" />
      <path d="M21 50 V32 C21 24 25 19 32 16 C39 19 43 24 43 32 V50" stroke="#f5efe4" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="38" r="5" fill="#d9a441" />
      <circle cx="14" cy="54" r="3" fill="#d9a441" />
      <circle cx="50" cy="54" r="3" fill="#d9a441" />
    </svg>
  )
}

/** Logo + nom « Riad**ivo** » de la charte */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-display font-semibold tracking-tight ${className}`} dir="ltr">
      Riad<span className="font-normal opacity-80">ivo</span>
    </span>
  )
}

const userInitials = (name: string) =>
  name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')

export function Layout() {
  const { t } = useTranslation()
  const { property, properties, setPropertyId, session, isPro, isAdmin, isOwner, job, can, accessReady, categories } = useApp()
  const location = useLocation()
  // compteur « À attribuer » : l'entrée de menu n'apparaît que si le riad vend
  // par catégorie (catégories créées) ou a des réservations en attente
  const [unassignedCount, setUnassignedCount] = useState(0)
  useEffect(() => {
    if (!property) return setUnassignedCount(0)
    supabase
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('property_id', property.id)
      .is('room_id', null)
      .not('status', 'in', '("cancelled","blocked")')
      .then(({ count }) => setUnassignedCount(count ?? 0))
  }, [property?.id, location.pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  const showAttribution = categories.length > 0 || unassignedCount > 0
  // pages autorisées selon le rôle du collaborateur
  const visibleSections = sections
    .map((s) => ({
      ...s,
      items: s.items.filter(
        (l) => (!PATH_MODULE[l.to] || can(PATH_MODULE[l.to])) && (l.to !== '/attribution' || showAttribution),
      ),
    }))
    .filter((s) => s.items.length)
  const required = PATH_MODULE[location.pathname]
  const email = session?.user.email ?? ''
  const displayUser = (session?.user.user_metadata?.full_name as string | undefined)?.trim() || email.split('@')[0]
  const [cookiesOpen, setCookiesOpen] = useState(false)
  // mobile : menu complet ouvert depuis la barre d'onglets
  const [menuOpen, setMenuOpen] = useState(false)
  // une seule cloche montée à la fois (canal temps réel, notifications du bureau)
  const isDesktop = useIsDesktop()
  useEffect(() => setMenuOpen(false), [location.pathname, location.search])
  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : ''
    return () => {
      document.body.style.overflow = ''
    }
  }, [menuOpen])

  const allItems = visibleSections.flatMap((s) => s.items)
  // onglets du bas : les 4 pages les plus utiles parmi celles autorisées pour ce rôle
  const tabs = MOBILE_TABS.map((to) => allItems.find((l) => l.to === to))
    .filter((l): l is Item => !!l)
    .slice(0, 4)
  const current = [...allItems, ...BOTTOM_ITEMS].find((l) => (l.to === '/' ? location.pathname === '/' : location.pathname.startsWith(l.to)))
  const logout = async () => {
    await disablePush()
    await supabase.auth.signOut()
  }

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* Mobile : barre du haut (riad, page en cours, notifications) */}
      <header className="sticky top-0 z-30 border-b border-sand-200/80 bg-sand-50/95 pt-[env(safe-area-inset-top)] backdrop-blur md:hidden print:hidden">
        <div className="flex h-14 items-center gap-3 px-4">
          <Logo className="h-8 w-8" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-[17px] leading-tight font-semibold text-ink">{current ? t(`nav.${current.key}`) : 'Riadivo'}</div>
            <div className="truncate text-[11px] text-stone-500">{property?.name}</div>
          </div>
          {!isDesktop && <NotificationBell />}
        </div>
      </header>

      <aside className="hidden shrink-0 flex-col gap-5 border-e border-sand-200 bg-sand-50 p-5 md:sticky md:top-0 md:flex md:h-screen md:w-64 md:overflow-y-auto print:hidden">
        <div className="flex items-center gap-3">
          <Logo className="h-9 w-9" />
          <div className="min-w-0 flex-1">
            <Wordmark className="block text-lg leading-tight" />
            {properties.length > 1 ? (
              <select
                className="w-full truncate bg-transparent text-xs text-stone-500 outline-none"
                value={property?.id}
                onChange={(e) => setPropertyId(e.target.value)}
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="truncate text-xs text-stone-500">{property?.name}</div>
            )}
          </div>
          {isDesktop && <NotificationBell />}
        </div>

        {can('planning') && <StaysCard />}

        <nav className="flex flex-col gap-4">
          {visibleSections.map((s) => (
            <div key={s.key} className="flex flex-col gap-1">
              <div className="eyebrow px-3 pb-1">{t(`nav.${s.key}`)}</div>
              {s.items.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.to === '/'}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-xl px-3 py-2 text-sm whitespace-nowrap transition ${
                      isActive ? 'bg-ink font-medium text-white shadow-sm' : 'text-stone-600 hover:bg-sand-100 hover:text-ink'
                    }`
                  }
                >
                  <Icon d={l.icon} />
                  {t(`nav.${l.key}`)}
                  {l.to === '/attribution' && unassignedCount > 0 && (
                    <span className="ms-auto rounded-full bg-brand-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{unassignedCount}</span>
                  )}
                  {l.pro && !isPro && <span className="ms-auto rounded bg-brand-100 px-1.5 text-[10px] font-semibold text-brand-700">PRO</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {/* Bas du menu : compte, synchronisation OTA, profil */}
        <div className="mt-auto space-y-4">
          <div className="flex flex-col gap-1">
            {[...BOTTOM_ITEMS, ...(isAdmin ? [ADMIN_ITEM] : [])].map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2 text-sm whitespace-nowrap transition ${
                    isActive ? 'bg-ink font-medium text-white shadow-sm' : 'text-stone-600 hover:bg-sand-100 hover:text-ink'
                  }`
                }
              >
                <Icon d={l.icon} />
                {t(`nav.${l.key}`)}
              </NavLink>
            ))}
          </div>

          <div className="space-y-4">
            <InstallApp variant="sidebar" />
            {isOwner && <TrialBadge />}
            {isOwner && <OtaStatus />}
            <div className="border-t border-sand-200 pt-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zellige-500 text-sm font-semibold text-white uppercase">
                  {userInitials(displayUser)}
                </div>
                <div className="min-w-0">
                  <div className="truncate font-medium">{displayUser}</div>
                  <div className="truncate text-xs text-stone-500">{email}</div>
                  {accessReady && (
                    <div className="truncate text-xs font-medium text-zellige-700">{isOwner ? t('team.job_owner') : t(`team.job_${job ?? 'custom'}`)}</div>
                  )}
                </div>
              </div>
              <div className="mt-3 flex flex-col items-start gap-1.5 text-xs">
                <Link to="/settings?tab=profile#password" className="text-stone-600 underline-offset-2 hover:text-ink hover:underline">
                  {t('settings.myPassword')}
                </Link>
                <button className="text-stone-600 underline-offset-2 hover:text-ink hover:underline" onClick={() => setCookiesOpen(true)}>
                  {t('settings.manageCookies')}
                </button>
                <span className="flex gap-3 text-stone-500">
                  <Link to="/mentions-legales" target="_blank" className="hover:text-ink hover:underline">
                    {t('legal.notice')}
                  </Link>
                  <Link to="/confidentialite" target="_blank" className="hover:text-ink hover:underline">
                    {t('legal.privacyShort')}
                  </Link>
                </span>
              </div>
              <button className="btn-ghost mt-3 w-full py-2 text-sm" onClick={logout}>
                ↪ {t('nav.logout')}
              </button>
            </div>
          </div>
        </div>
      </aside>
      <Tour />
      {cookiesOpen && <CookiesModal onClose={() => setCookiesOpen(false)} />}
      <main className="min-w-0 flex-1 p-4 pb-[calc(6rem+env(safe-area-inset-bottom))] md:p-8 print:p-0">
        <div className="mx-auto max-w-7xl">
          <div className="print:hidden">
            <InstallApp variant="banner" />
            <DesktopPrompt />
          </div>
          {/* page non autorisée pour ce rôle : renvoi vers sa page d'accueil */}
          {required && !accessReady ? null : required && !can(required) ? <Navigate to={homePath(can)} replace /> : <Outlet />}
        </div>
      </main>

      {/* Mobile : barre d'onglets en bas, comme une application */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-sand-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden print:hidden">
        <div className="mx-auto flex max-w-lg">
          {tabs.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.to === '/'}
              className={({ isActive }) =>
                `flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 pt-2 pb-1.5 text-[10.5px] font-medium ${isActive && !menuOpen ? 'text-ink' : 'text-stone-400'}`
              }
            >
              {({ isActive }) => (
                <>
                  <span className={`flex h-7 w-12 items-center justify-center rounded-full transition ${isActive && !menuOpen ? 'bg-sand-100' : ''}`}>
                    <Icon d={l.icon} />
                  </span>
                  <span className="max-w-full truncate">{t(`navShort.${l.key}`, { defaultValue: t(`nav.${l.key}`) })}</span>
                </>
              )}
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 pt-2 pb-1.5 text-[10.5px] font-medium ${menuOpen || (!tabs.some((l) => l.to === current?.to) && current) ? 'text-ink' : 'text-stone-400'}`}
          >
            <span className={`flex h-7 w-12 items-center justify-center rounded-full transition ${menuOpen ? 'bg-sand-100' : ''}`}>
              <Icon d={menuOpen ? 'M6 6l12 12M18 6L6 18' : 'M4 6h16M4 12h16M4 18h16'} />
            </span>
            {t('navShort.menu')}
          </button>
        </div>
      </nav>

      {/* Mobile : menu complet (tous les modules, compte, réglages) */}
      {menuOpen && (
        <div className="fixed inset-0 z-30 md:hidden" onClick={() => setMenuOpen(false)}>
          <div className="absolute inset-0 bg-ink/30" />
          <div
            className="absolute inset-x-0 top-0 bottom-[calc(3.6rem+env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain bg-sand-50 px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-sand-200/70">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zellige-500 text-sm font-semibold text-white uppercase">
                {userInitials(displayUser)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-ink">{displayUser}</div>
                <div className="truncate text-xs text-stone-500">
                  {accessReady && (isOwner ? t('team.job_owner') : t(`team.job_${job ?? 'custom'}`))} · {email}
                </div>
                {properties.length > 1 && (
                  <select
                    className="mt-1 w-full rounded-lg border border-sand-200 bg-sand-50 px-2 py-1 text-sm"
                    value={property?.id}
                    onChange={(e) => setPropertyId(e.target.value)}
                  >
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            {can('planning') && (
              <div className="mb-4">
                <StaysCard />
              </div>
            )}
            {visibleSections.map((sec) => (
              <div key={sec.key} className="mb-4">
                <div className="eyebrow mb-2 px-1">{t(`nav.${sec.key}`)}</div>
                <div className="grid grid-cols-3 gap-2">
                  {sec.items.map((l) => (
                    <NavLink
                      key={l.to}
                      to={l.to}
                      end={l.to === '/'}
                      className={({ isActive }) =>
                        `relative flex flex-col items-center gap-1.5 rounded-2xl px-1 py-3 text-center text-[12px] leading-tight font-medium ring-1 transition motion-safe:active:scale-95 ${
                          isActive ? 'bg-ink text-white ring-ink' : 'bg-white text-ink ring-sand-200/70'
                        }`
                      }
                    >
                      <Icon d={l.icon} />
                      <span className="line-clamp-2">{t(`nav.${l.key}`)}</span>
                      {l.to === '/attribution' && unassignedCount > 0 && (
                        <span className="absolute top-1.5 end-1.5 rounded-full bg-brand-500 px-1.5 text-[9px] font-bold text-white">{unassignedCount}</span>
                      )}
                      {l.pro && !isPro && (
                        <span className="absolute top-1.5 end-1.5 rounded bg-brand-100 px-1 text-[9px] font-semibold text-brand-700">PRO</span>
                      )}
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
            <div className="mb-4 overflow-hidden rounded-2xl bg-white ring-1 ring-sand-200/70">
              {[...BOTTOM_ITEMS, ...(isAdmin ? [ADMIN_ITEM] : [])].map((l) => (
                <NavLink key={l.to} to={l.to} className="flex items-center gap-3 border-b border-sand-100 px-4 py-3.5 text-[15px] text-ink last:border-0">
                  <Icon d={l.icon} />
                  <span className="flex-1">{t(`nav.${l.key}`)}</span>
                  <span className="text-stone-300">›</span>
                </NavLink>
              ))}
            </div>
            <div className="space-y-3">
              <InstallApp variant="sidebar" />
              {isOwner && <TrialBadge />}
            </div>
            <button className="btn-ghost mt-4 w-full py-3 text-[15px]" onClick={() => (setMenuOpen(false), openTour())}>
              🎓 {t('tour.replay')}
            </button>
            <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-stone-500">
              <button onClick={() => setCookiesOpen(true)}>{t('settings.manageCookies')}</button>
              <Link to="/mentions-legales" target="_blank">
                {t('legal.notice')}
              </Link>
              <Link to="/confidentialite" target="_blank">
                {t('legal.privacyShort')}
              </Link>
            </div>
            <button className="btn-ghost mt-4 w-full py-3 text-[15px] text-red-600" onClick={logout}>
              ↪ {t('nav.logout')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Mobile : ordre de préférence des onglets du bas */
const MOBILE_TABS = ['/', '/planning', '/reservations', '/housekeeping', '/maintenance', '/cash', '/stock', '/messages', '/accounting', '/staff', '/stats']
const BOTTOM_ITEMS: Item[] = [
  {
    to: '/settings',
    key: 'settings',
    icon: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  },
  {
    to: '/support',
    key: 'support',
    icon: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 15.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5.6 5.6l3.9 3.9M14.5 14.5l3.9 3.9M14.5 9.5l3.9-3.9M5.6 18.4l3.9-3.9',
  },
]
const ADMIN_ITEM: Item = { to: '/admin', key: 'admin', icon: 'M12 3l8 4v5c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V7l8-4z' }

/** Rappel de l'essai Pro (jours restants) ou de sa fin */
function TrialBadge() {
  const { t } = useTranslation()
  const { trialDaysLeft, trialEnded, isPro } = useApp()
  if (trialDaysLeft == null && !(trialEnded && !isPro)) return null
  const urgent = trialDaysLeft != null && trialDaysLeft <= 3
  return (
    <Link
      to="/settings?tab=subscription"
      className={`mb-2 block rounded-xl border px-3 py-2.5 text-xs transition hover:brightness-95 ${urgent || trialEnded ? 'border-brand-500/30 bg-brand-50' : 'border-sand-200 bg-sand-50'}`}
    >
      <div className="flex items-center gap-2 font-semibold text-ink">
        <span className="rounded bg-ink px-1.5 py-0.5 text-[10px] text-sand-100">Pro</span>
        {trialDaysLeft != null ? t('trial.badge') : t('trial.ended')}
        {trialDaysLeft != null && <span className="ms-auto text-brand-600">{t('trial.daysLeft', { count: trialDaysLeft })}</span>}
      </div>
      <div className="mt-1 text-brand-600">{t('trial.choose')} →</div>
    </Link>
  )
}

function useIsDesktop() {
  const query = '(min-width: 768px)'
  const [v, setV] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setV(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return v
}
