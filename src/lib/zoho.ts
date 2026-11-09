import { supabase } from './supabase'

/**
 * Envoie automatiquement vers Zoho Books ce qui n'y est pas encore (factures, paiements, annulations, dépenses).
 * Ne fait rien si Zoho n'est pas connecté pour ce riad ; ne bloque jamais l'utilisateur en cas d'erreur
 * (le détail est dans le journal de l'onglet Zoho Books).
 */
export async function autoSyncZoho(propertyId: string): Promise<{ synced: boolean; errors: number }> {
  const { data: status } = await supabase.rpc('zoho_status', { p_property: propertyId })
  if (!status) return { synced: false, errors: 0 }
  const { data, error } = await supabase.functions.invoke('zoho-api', { body: { action: 'sync', property_id: propertyId } })
  if (error) return { synced: false, errors: 1 }
  return { synced: true, errors: Number((data as { errors?: number })?.errors ?? 0) }
}
