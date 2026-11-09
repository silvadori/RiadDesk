import type { PostgrestError } from '@supabase/supabase-js'
import i18n from '../i18n'

export function friendlyError(error: PostgrestError | Error | null): string | null {
  if (!error) return null
  if ('code' in error && error.code === '23P01') return i18n.t('errors.doubleBooking')
  if ('code' in error && error.code === '23514') return i18n.t('errors.invalidDates')
  return error.message
}
