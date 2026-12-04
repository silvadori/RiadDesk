import { useTranslation } from 'react-i18next'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Layout } from './components/Layout'
import { AppProvider, useApp } from './lib/AppContext'
import { supabaseConfigured } from './lib/supabase'
import { Accounting } from './pages/Accounting'
import { Cash } from './pages/Cash'
import { Dashboard } from './pages/Dashboard'
import { Housekeeping } from './pages/Housekeeping'
import { HousekeepingApp } from './pages/HousekeepingApp'
import { Landing } from './pages/Landing'
import { Settings } from './pages/Settings'
import { Support } from './pages/Support'
import { Admin } from './pages/Admin'
import { Login } from './pages/Login'
import { Messages } from './pages/Messages'
import { Guidebook } from './pages/Guidebook'
import { Services } from './pages/Services'
import { GuidebookPublic } from './pages/GuidebookPublic'
import { CheckinPublic } from './pages/CheckinPublic'
import { ReviewPublic } from './pages/ReviewPublic'
import { Reviews } from './pages/Reviews'
import { Maintenance } from './pages/Maintenance'
import { Stock } from './pages/Stock'
import { Reports } from './pages/Reports'
import { Invitation } from './pages/Invitation'
import { LegalNotice, PrivacyPolicy } from './pages/LegalPages'
import { TimeClockApp } from './pages/TimeClockApp'
import { Onboarding } from './pages/Onboarding'
import { Reservations } from './pages/Reservations'
import { Planning } from './pages/Planning'
import { Pricing } from './pages/Pricing'
import { PublicSite } from './pages/PublicSite'
import { Rooms } from './pages/Rooms'
import { Staff } from './pages/Staff'
import { Stats } from './pages/Stats'
import { StdnDeclarations } from './pages/StdnDeclarations'
import { Unassigned } from './pages/Unassigned'
import { WebsiteEditor } from './pages/WebsiteEditor'

function Gate() {
  const { t } = useTranslation()
  const { session, authLoading, property, dataLoading, properties, isAdmin, adminChecked } = useApp()
  const location = useLocation()

  if (authLoading || (session && dataLoading && !properties.length)) {
    return <div className="flex min-h-screen items-center justify-center text-stone-400">{t('common.loading')}</div>
  }
  if (!session) {
    // visiteur : landing page sur « / », connexion / inscription sinon
    if (location.pathname === '/') return <Landing />
    return <Login initialMode={location.pathname === '/signup' ? 'signUp' : 'signIn'} />
  }
  // invitation en attente (après connexion ou création du compte)
  const pendingInvite = localStorage.getItem('pendingInvite')
  if (pendingInvite) return <Navigate to={`/invitation/${pendingInvite}`} replace />
  if (!property) return <Onboarding />

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="planning" element={<Planning />} />
        <Route path="cash" element={<Cash />} />
        <Route path="housekeeping" element={<Housekeeping />} />
        <Route path="stats" element={<Stats />} />
        <Route path="accounting" element={<Accounting />} />
        <Route path="staff" element={<Staff />} />
        <Route path="pricing" element={<Pricing />} />
        <Route path="website" element={<WebsiteEditor />} />
        <Route path="billing" element={<Navigate to="/settings?tab=subscription" replace />} />
        <Route path="settings" element={<Settings />} />
        <Route path="support" element={<Support />} />
        <Route path="admin" element={!adminChecked ? null : isAdmin ? <Admin /> : <Navigate to="/" replace />} />
        <Route path="reservations" element={<Reservations />} />
        <Route path="attribution" element={<Unassigned />} />
        <Route path="stdn" element={<StdnDeclarations />} />
        <Route path="rooms" element={<Rooms />} />
        <Route path="messages" element={<Messages />} />
        <Route path="guidebook" element={<Guidebook />} />
        <Route path="services" element={<Services />} />
        <Route path="reviews" element={<Reviews />} />
        <Route path="maintenance" element={<Maintenance />} />
        <Route path="stock" element={<Stock />} />
        <Route path="reports" element={<Reports />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

function SetupMissing() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-50 p-4">
      <div className="card max-w-md space-y-2">
        <div className="text-2xl font-bold text-brand-600">Riadivo</div>
        <h1 className="font-semibold">{t('setup.title')}</h1>
        <p className="text-sm text-stone-600">{t('setup.body')}</p>
      </div>
    </div>
  )
}

export default function App() {
  if (!supabaseConfigured) return <SetupMissing />
  return (
    <BrowserRouter>
      <Routes>
        {/* Site public de réservation : sans connexion */}
        <Route path="/site/:slug" element={<PublicSite />} />
        {/* Web app ménage (QR code) : sans connexion */}
        <Route path="/menage/:token" element={<HousekeepingApp />} />
        <Route path="/pointage/:token" element={<TimeClockApp />} />
        <Route path="/livret/:token" element={<GuidebookPublic />} />
        <Route path="/avis/:token" element={<ReviewPublic />} />
        <Route path="/enregistrement/:token" element={<CheckinPublic />} />
        <Route path="/landing" element={<Landing />} />
        <Route path="/mentions-legales" element={<LegalNotice />} />
        <Route path="/confidentialite" element={<PrivacyPolicy />} />
        <Route
          path="/invitation/:token"
          element={
            <AppProvider>
              <Invitation />
            </AppProvider>
          }
        />
        <Route
          path="*"
          element={
            <AppProvider>
              <Gate />
            </AppProvider>
          }
        />
      </Routes>
    </BrowserRouter>
  )
}
