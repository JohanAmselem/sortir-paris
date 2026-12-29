/** « Trois sorties vérifiées ce soir » (IDE-003) : les règles. Relues à la main entre 18 h et 18 h 30 ; sans preuve, rien ne s'affiche. */
import { formatHour } from './agenda-view'
import { parisISODate, parisParts } from './paris-time'
import type { CardEvent } from './events/types'

export const VERIFIED_MAX = 3
/** Au-delà, l'essai s'arrête (audit § 10, expérience 3). */
export const MINUTES_MAX = 20
export const WRONG_MAX = 2
export const TRIAL_EVENINGS = 14

export interface EveningCheck {
  day: string
  eventId: string
  checkedAt: Date
  startDate: Date
  priceMin: number
  stillRight: boolean | null
}

const minuteOf = (d: Date) => {
  const p = parisParts(d)
  return p.hour * 60 + p.minute
}
/** De 18 h 00 à 18 h 30, heure de Paris. */
export const checkWindowOpen = (now: Date) => minuteOf(now) >= 18 * 60 && minuteOf(now) < 18 * 60 + 30

/** À partir de 19 h, on dit si la sortie était encore juste. */
export const ratingOpen = (now: Date) => minuteOf(now) >= 19 * 60

/** La relecture vaut encore : faite ce soir à temps, et ni l'heure, ni le prix, ni les places n'ont changé depuis. */
export function stillVerified(check: EveningCheck, card: Pick<CardEvent, 'startDate' | 'priceMin' | 'soldOut'>, now: Date): boolean {
  const start = new Date(card.startDate)
  return (
    check.day === parisISODate(now) &&
    checkWindowOpen(check.checkedAt) &&
    parisISODate(check.checkedAt) === check.day &&
    check.stillRight !== false &&
    !card.soldOut &&
    start.getTime() === check.startDate.getTime() &&
    card.priceMin === check.priceMin &&
    start > now
  )
}

export const verifiedTitle = (n: number) => (n === 1 ? 'Une sortie vérifiée ce soir' : `${n === 2 ? 'Deux' : 'Trois'} sorties vérifiées ce soir`)
export const seenAt = (checkedAt: Date) => `Places vues à ${formatHour(checkedAt)}`

export interface Evening {
  day: string
  shown: number
  /** De la première à la dernière relecture. */
  minutes: number
  wrong: number
}

/** Le bilan de l'essai, soir par soir, le plus récent d'abord. */
export function evenings(checks: EveningCheck[]): Evening[] {
  const days = new Map<string, EveningCheck[]>()
  for (const c of checks) days.set(c.day, [...(days.get(c.day) ?? []), c])
  return [...days]
    .map(([day, list]) => {
      const at = list.map((c) => c.checkedAt.getTime())
      return { day, shown: list.length, minutes: Math.ceil((Math.max(...at) - Math.min(...at)) / 60_000), wrong: list.filter((c) => c.stillRight === false).length }
    })
    .sort((a, b) => b.day.localeCompare(a.day))
}

/** Pourquoi arrêter l'essai, ou `null`. */
export function stopReason(list: Evening[], today: string): string | null {
  const weekAgo = new Date(Date.parse(today) - 6 * 86400_000).toISOString().slice(0, 10)
  const wrong = list.filter((e) => e.day >= weekAgo).reduce((n, e) => n + e.wrong, 0)
  if (wrong >= WRONG_MAX) return `${wrong} sorties fausses en sept jours : l’essai doit s’arrêter.`
  const long = list.find((e) => e.minutes > MINUTES_MAX)
  return long ? `Un soir a pris ${long.minutes} minutes : l’essai doit s’arrêter au-delà de ${MINUTES_MAX}.` : null
}
