import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Job, Module } from './access'
import { supabase } from './supabase'
import type { Property, Room, RoomCategory, Subscription } from './types'

interface AppState {
  session: Session | null
  authLoading: boolean
  properties: Property[]
  property: Property | null
  setPropertyId: (id: string) => void
  rooms: Room[]
  reloadProperties: () => Promise<void>
  reloadRooms: () => Promise<void>
  /** catégories de chambres (vide = le riad vend chambre par chambre) */
  categories: RoomCategory[]
  reloadCategories: () => Promise<void>
  dataLoading: boolean
  subscription: Subscription | null
  isPro: boolean
  /** Jours d'essai Pro restants (aujourd'hui inclus), null hors essai */
  trialDaysLeft: number | null
  /** L'essai gratuit est terminé et le riad est revenu au Gratuit */
  trialEnded: boolean
  isAdmin: boolean
  adminChecked: boolean
  reloadSubscription: () => Promise<void>
  /** Propriétaire du riad courant (tous les droits, utilisateurs, réglages, abonnement) */
  isOwner: boolean
  /** Rôle du collaborateur (null pour le propriétaire) */
  job: Job | null
  /** Accès à un module du riad courant */
  can: (m: Module) => boolean
  /** Droits du riad courant chargés */
  accessReady: boolean
}

const AppContext = createContext<AppState | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [properties, setProperties] = useState<Property[]>([])
  const [propertyId, setPropertyIdState] = useState<string | null>(localStorage.getItem('propertyId'))
  const [rooms, setRooms] = useState<Room[]>([])
  const [categories, setCategories] = useState<RoomCategory[]>([])
  const [dataLoading, setDataLoading] = useState(false)
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  // id de l'utilisateur pour lequel la vérification admin a été faite
  const [adminCheckedFor, setAdminCheckedFor] = useState<string | null>(null)
  const [member, setMember] = useState<{ property_id: string; role: string; job: Job | null; permissions: Module[] } | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setAuthLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const reloadProperties = useCallback(async () => {
    setDataLoading(true)
    const { data } = await supabase.from('properties').select('*').order('created_at')
    setProperties(data ?? [])
    setDataLoading(false)
  }, [])

  useEffect(() => {
    if (session) reloadProperties()
    else setProperties([])
  }, [session, reloadProperties])

  const property = properties.find((p) => p.id === propertyId) ?? properties[0] ?? null

  const reloadRooms = useCallback(async () => {
    if (!property) return setRooms([])
    const { data } = await supabase
      .from('rooms')
      .select('*')
      .eq('property_id', property.id)
      .order('position')
      .order('name')
    setRooms(data ?? [])
  }, [property?.id])

  useEffect(() => {
    reloadRooms()
  }, [reloadRooms])

  const reloadCategories = useCallback(async () => {
    if (!property) return setCategories([])
    const { data } = await supabase
      .from('room_categories')
      .select('*')
      .eq('property_id', property.id)
      .order('position')
      .order('name')
    setCategories(data ?? [])
  }, [property?.id])

  useEffect(() => {
    reloadCategories()
  }, [reloadCategories])

  const reloadSubscription = useCallback(async () => {
    if (!property) return setSubscription(null)
    const { data } = await supabase.from('subscriptions').select('*').eq('property_id', property.id).maybeSingle()
    setSubscription(data)
  }, [property?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    reloadSubscription()
  }, [reloadSubscription])

  // droits de l'utilisateur sur le riad courant
  useEffect(() => {
    if (!property || !session) return setMember(null)
    supabase
      .from('property_members')
      .select('property_id, role, job, permissions')
      .eq('property_id', property.id)
      .eq('user_id', session.user.id)
      .maybeSingle()
      .then(({ data }) => setMember(data as typeof member))
  }, [property?.id, session?.user.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const accessReady = !!member && member.property_id === property?.id
  const isOwner = accessReady && member!.role === 'owner'
  const can = (m: Module) => isOwner || (accessReady && member!.permissions.includes(m))

  useEffect(() => {
    if (!session) return setIsAdmin(false)
    const uid = session.user.id
    supabase
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', uid)
      .maybeSingle()
      .then(({ data }) => {
        setIsAdmin(!!data)
        setAdminCheckedFor(uid)
      })
  }, [session])

  const adminChecked = !!session && adminCheckedFor === session.user.id
  const today = new Date().toISOString().slice(0, 10)
  const s = subscription
  const inPeriod = !!s && (!s.current_period_end || s.current_period_end >= today)
  const isPro = !!s && s.plan === 'pro' && (s.status === 'active' || (s.is_trial && s.status === 'pending_payment')) && inPeriod
  const trialDaysLeft =
    s?.is_trial && isPro && s.current_period_end
      ? Math.round((new Date(s.current_period_end).getTime() - new Date(today).getTime()) / 86400000) + 1
      : null
  const trialEnded = !!s?.is_trial && !inPeriod && s.status !== 'pending_payment'

  const setPropertyId = (id: string) => {
    localStorage.setItem('propertyId', id)
    setPropertyIdState(id)
  }

  return (
    <AppContext.Provider
      value={{
        session,
        authLoading,
        properties,
        property,
        setPropertyId,
        rooms,
        reloadProperties,
        reloadRooms,
        categories,
        reloadCategories,
        dataLoading,
        subscription,
        isPro,
        trialDaysLeft,
        trialEnded,
        isAdmin,
        adminChecked,
        reloadSubscription,
        isOwner,
        job: isOwner ? null : (member?.job ?? null),
        can,
        accessReady,
      }}
    >
      {children}
    </AppContext.Provider>
  )
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside AppProvider')
  return ctx
}
