/** Quand part la lettre : le jeudi à 11 h, heure de Paris (été comme hiver), au rythme choisi. PUR. */
import { parisDate, parisISODate, parisParts } from '../paris-time'
import type { Frequency } from './frequency'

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

const DAY = 86400_000
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY)
const addDays = (issue: string, n: number) => new Date(Date.parse(issue) + n * DAY).toISOString().slice(0, 10)

/** Le premier jeudi du mois : le jour de la lettre mensuelle. */
export const isFirstThursday = (issue: string) => Number(issue.slice(8)) <= 7

/** Cette lettre part-elle ce jeudi ? `last` : le jeudi de la dernière lettre envoyée à cette personne. */
export function isDue(frequency: Frequency, issue: string, last: string | null): boolean {
  if (frequency === 'monthly') return isFirstThursday(issue)
  return frequency === 'weekly' || !last || days(last, issue) >= 14
}

/** Combien de jours couvre la lettre de ce jeudi : jusqu'à la veille de la suivante. */
export function periodDays(frequency: Frequency, issue: string): number {
  if (frequency !== 'monthly') return frequency === 'weekly' ? 7 : 14
  return isFirstThursday(addDays(issue, 28)) ? 28 : 35
}

const range = (now: Date, from: number, to: number) => {
  const p = parisParts(now)
  const day = (n: number) => parisISODate(parisDate(p.year, p.month, p.day + n, 12))
  return `${day(from)}..${day(to)}`
}

/** Périodes de la lettre : jusqu'à la suivante, les 4 semaines d'après, puis jusqu'à un an. */
export function letterWindows(now: Date, frequency: Frequency = 'weekly') {
  const n = periodDays(frequency, issueOf(now))
  return { period: range(now, 0, n - 1), next: range(now, n, n + 27), year: range(now, n + 28, 365) }
}

/** Le jeudi de la prochaine lettre : pour quelqu'un qui s'inscrit maintenant (`last` nul), ou qui change de rythme. */
export function nextIssue(now: Date, frequency: Frequency = 'weekly', last: string | null = null): string {
  let issue = issueOf(now)
  // La lettre du jour est déjà partie, ou le dernier passage est fini : jusque-là, un nouvel inscrit la reçoit encore.
  if (issue === parisISODate(now) && (parisParts(now).hour >= LETTER_LAST_HOUR || last === issue)) issue = addDays(issue, 7)
  while (!isDue(frequency, issue, last)) issue = addDays(issue, 7)
  return issue
}
