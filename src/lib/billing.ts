import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { DEFAULT_PRICING_PLAN, type PaymentInfo, type Pricing } from './types'

/** Tarifs publics (lisibles sans connexion) */
export function usePricing() {
  const [pricing, setPricing] = useState<Pricing>(DEFAULT_PRICING_PLAN)
  useEffect(() => {
    supabase
      .from('platform_settings')
      .select('value')
      .eq('key', 'pricing')
      .maybeSingle()
      .then(({ data }) => data?.value && setPricing({ ...DEFAULT_PRICING_PLAN, ...(data.value as Pricing) }))
  }, [])
  return pricing
}

/** Coordonnées de paiement (RIB, CashPlus) — utilisateurs connectés */
export async function loadPaymentInfo(): Promise<PaymentInfo | null> {
  const { data } = await supabase.from('platform_settings').select('value').eq('key', 'payment').maybeSingle()
  return (data?.value as PaymentInfo) ?? null
}

export const PRO_FEATURES = ['channels', 'rooms', 'website', 'pricing', 'zoho', 'sheet', 'reconcile', 'support'] as const
export const FREE_FEATURES = ['planning', 'reservations', 'whatsapp', 'housekeeping', 'cash', 'invoices', 'stats'] as const
