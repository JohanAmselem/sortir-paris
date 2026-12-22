/** Quand part la lettre : le jeudi à 11 h, heure de Paris (été comme hiver). PUR. */
import { parisDate, parisISODate, parisParts } from '../paris-time'

export const LETTER_WEEKDAY = 4
export const LETTER_HOUR = 11
/** Rattrapage : les passages suivants, jusqu'à 14 h, prennent les abonnés restants. */
export const LETTER_LAST_HOUR = 14

export function isLetterTime(now: Date): boolean {
  const p = parisParts(now)
  return p.weekday === LETTER_WEEKDAY && p.hour >= LETTER_HOUR && p.hour < LETTER_LAST_HOUR
}

/** Numéro de la lettre : le jeudi du jour, ou le prochain (« 2026-12-24 »). */
export function issueOf(now: Date): string {
  const p = parisParts(now)
  const ahead = (LETTER_WEEKDAY - p.weekday + 7) % 7
  return parisISODate(parisDate(p.year, p.month, p.day + ahead, 12))
}

const range = (now: Date, from: number, to: number) => {
  const p = parisParts(now)
  const day = (n: number) => parisISODate(parisDate(p.year, p.month, p.day + n, 12))
  return `${day(from)}..${day(to)}`
}

/** Périodes de la lettre : 7 jours, les 4 semaines suivantes, puis jusqu'à un an. */
export function letterWindows(now: Date) {
  return { week: range(now, 0, 6), month: range(now, 7, 34), year: range(now, 35, 365) }
}

/** « jeudi 24 décembre » : la prochaine lettre, pour quelqu'un qui s'inscrit maintenant. */
export function nextLetterDate(now: Date): Date {
  const p = parisParts(now)
  let ahead = (LETTER_WEEKDAY - p.weekday + 7) % 7
  if (ahead === 0 && p.hour >= LETTER_HOUR) ahead = 7
  return parisDate(p.year, p.month, p.day + ahead, LETTER_HOUR)
}
