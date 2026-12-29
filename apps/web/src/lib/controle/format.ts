import { parisISODate } from '@/lib/paris-time'

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2 })
export const formatPriceValue = (cents: number) => (cents <= 0 ? 'Gratuit' : euros.format(cents / 100))

/** Jours de Paris entre deux instants : hier = 1. */
export function parisDayGap(from: Date, to: Date): number {
  const day = (d: Date) => Date.parse(`${parisISODate(d)}T00:00:00Z`)
  return Math.round((day(to) - day(from)) / 86400_000)
}
