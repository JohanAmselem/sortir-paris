/**
 * Vrais jours d'une sortie (CAT-002, FIC-002, FIC-007). Pur : site, API et tests.
 * On ne montre des jours que si la source les donne tous ; une seule séance sûre donne
 * « Prochaine : … », et une période seule renvoie à la billetterie.
 */
import { formatHour, premier } from '../agenda-view'
import { DEFAULT_DURATION_MS, formatLongDay, isLongRun, parisDate, parisNightDay, parisParts, type EventTiming } from '../paris-time'

export type DaysKnown = 'all' | 'next' | 'unknown'
export interface SessionInfo {
  daysKnown: DaysKnown
  /** Débuts ISO, triés : toutes les séances ('all') ou la prochaine ('next'). */
  sessions: string[]
  sessionMinutes: number | null
}

export type Dated = EventTiming & SessionInfo & { category?: { slug: string } | null }

/** Fiches concernées : théâtre, humour et comédies musicales, expositions. */
const RUNS = new Set(['theatre', 'spectacles', 'expos'])
const DAY = 86400_000
/** Au-delà, ce sont les horaires d'un lieu ouvert, pas une représentation. */
const OPENING_MIN = 240

const lengthMs = (e: SessionInfo) => (e.sessionMinutes ? e.sessionMinutes * 60_000 : DEFAULT_DURATION_MS)
/** « mardi 29 décembre », « vendredi 1er janvier » : l'année seulement quand on pourrait se tromper. */
const dayName = (d: Date, now: Date) => premier(formatLongDay(d, d.getTime() - now.getTime() < 300 * DAY ? d : now))
const isEvening = (d: Date) => parisParts(d).hour >= 18 || parisParts(d).hour < 5
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Les séances qui ne sont pas finies. */
export const upcomingSessions = (e: SessionInfo, now: Date): Date[] => e.sessions.map((s) => new Date(s)).filter((d) => d.getTime() + lengthMs(e) > now.getTime())

const nightKey = (d: Date) => {
  const n = parisNightDay(d)
  return `${n.year}-${String(n.month).padStart(2, '0')}-${String(n.day).padStart(2, '0')}`
}

export interface SessionDay {
  /** Jour de la soirée, 2026-12-28. */
  key: string
  /** « Lun. » */
  weekday: string
  day: number
  /** « lundi 28 décembre » */
  long: string
  /** Mois écrit quand il change dans la bande : « janv. » */
  month: string | null
  starts: string[]
  /** « 15 h et 20 h » */
  hours: string
}

const SHORT = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.']
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const PLURAL = ['dimanches', 'lundis', 'mardis', 'mercredis', 'jeudis', 'vendredis', 'samedis']
const FULL_MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} et ${xs.at(-1)}`)

/** Midi du jour : loin des changements d'heure et de la bascule de 5 h. */
const noon = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return parisDate(y, m, d, 12)
}

export function sessionDays(e: SessionInfo, now: Date): SessionDay[] {
  if (e.daysKnown !== 'all') return []
  const byDay = new Map<string, Date[]>()
  for (const d of upcomingSessions(e, now)) byDay.set(nightKey(d), [...(byDay.get(nightKey(d)) ?? []), d])
  let month = 0
  return [...byDay].map(([key, starts]) => {
    const n = parisNightDay(noon(key))
    const newMonth = month && month !== n.month ? MONTHS[n.month - 1] : null
    month = n.month
    const hours = [...new Set(starts.map((s) => formatHour(s)))]
    return {
      key, weekday: SHORT[n.weekday % 7], day: n.day, long: dayName(noon(key), now), month: newMonth,
      starts: starts.map((s) => s.toISOString()),
      hours: hours.length > 3 ? `de ${hours[0]} à ${hours.at(-1)}` : list(hours),
    }
  })
}

/**
 * « Pas de séance le vendredi 1er janvier, ni les lundis et mardis de janvier. »
 * null quand il y a une séance chaque jour, ou quand les jours sans séance n'ont pas de règle simple.
 */
export function closedSentence(days: SessionDay[], now: Date, expo = false): string | null {
  if (days.length < 2) return null
  const open = new Set(days.map((d) => d.key))
  const closed: Array<{ key: string; weekday: number; month: number }> = []
  const seen = new Map<string, number>()
  for (let t = noon(days[0].key).getTime(); t <= noon(days.at(-1)!.key).getTime(); t += DAY) {
    const n = parisNightDay(new Date(t))
    const key = nightKey(new Date(t))
    const slot = `${n.month}/${n.weekday}`
    seen.set(slot, (seen.get(slot) ?? 0) + 1)
    if (!open.has(key)) closed.push({ key, weekday: n.weekday, month: n.month })
  }
  if (!closed.length) return null
  const total = (weekday: number) => [...seen].reduce((n, [slot, k]) => n + (slot.endsWith(`/${weekday}`) ? k : 0), 0)
  const missing = (weekday: number, month?: number) => closed.filter((c) => c.weekday === weekday && (!month || c.month === month)).length
  // Fermé à chaque fois, au moins deux fois : sur toute la période (« les mardis »), sinon sur un mois.
  const always = [0, 1, 2, 3, 4, 5, 6].filter((w) => total(w) >= 2 && missing(w) === total(w))
  const byMonth = new Map<number, number[]>()
  for (const [slot, n] of seen) {
    const [month, weekday] = slot.split('/').map(Number)
    if (!always.includes(weekday) && n >= 2 && missing(weekday, month) === n) byMonth.set(month, [...(byMonth.get(month) ?? []), weekday])
  }
  const singles = closed.filter((c) => !always.includes(c.weekday) && !byMonth.get(c.month)?.includes(c.weekday))
  if (singles.length > 3 || byMonth.size > 1) return null
  const names = (ws: number[]) => list([...ws].sort((a, b) => (a || 7) - (b || 7)).map((w) => PLURAL[w]))
  const parts = [
    singles.length ? `le ${list(singles.map((c) => dayName(noon(c.key), now)))}` : null,
    always.length ? `les ${names(always)}` : null,
    ...[...byMonth].map(([m, ws]) => `les ${names(ws)} ${/^[ao]/.test(FULL_MONTHS[m - 1]) ? 'd’' : 'de '}${FULL_MONTHS[m - 1]}`),
  ].filter(Boolean)
  return `${expo ? 'Fermé' : 'Pas de séance'} ${parts.join(expo ? ' et ' : ', ni ')}.`
}

/** « ce soir, 19 h », « demain, 20 h », « mardi 5 janvier, 20 h ». */
export function sessionLabel(d: Date, now: Date): string {
  const [a, b] = [nightKey(d), nightKey(now)]
  const gap = Math.round((noon(a).getTime() - noon(b).getTime()) / DAY)
  const hour = formatHour(d)
  if (gap === 0) return `${isEvening(d) ? 'ce soir' : 'aujourd’hui'}, ${hour}`
  if (gap === 1) return `demain, ${hour}`
  return `${dayName(d, now)}, ${hour}`
}

export interface RunView {
  primary: string
  secondary: string | null
  days: SessionDay[]
  closed: string | null
  /** Début de la prochaine séance, pour l'agenda du téléphone. */
  next: string | null
}

/** La ligne « Quand » d'une sortie à plusieurs dates ; null : l'écran garde sa présentation habituelle. */
export function runView(e: Dated, now: Date): RunView | null {
  if (!RUNS.has(e.category?.slug ?? '')) return null
  const ahead = upcomingSessions(e, now)
  const long = isLongRun(e)
  if (!long && ahead.length < 2) return null
  const expo = e.category?.slug === 'expos'
  const toCheck = expo ? 'Jours d’ouverture à vérifier sur la billetterie' : 'Jours de séance à vérifier sur la billetterie'
  const last = ahead.length > 1 ? ahead.at(-1)! : e.endDate ? new Date(e.endDate) : null
  const until = last ? `Jusqu’au ${dayName(last, now).replace(/^\S+ /, '')}` : null
  if (!ahead.length) return { primary: '', secondary: toCheck, days: [], closed: null, next: null }

  const opening = (e.sessionMinutes ?? 0) >= OPENING_MIN
  const running = opening && ahead[0] <= now ? ahead[0] : null
  // Une pièce commencée ne se rattrape pas : on annonce la suivante.
  const next = running ?? ahead.find((d) => d > now) ?? null
  if (!next) return { primary: 'Dernière séance en cours', secondary: until, days: [], closed: null, next: null }
  const primary = running ? `Ouvert jusqu’à ${formatHour(new Date(running.getTime() + lengthMs(e)))}` : `${expo ? 'Prochaine ouverture' : 'Prochaine'} : ${sessionLabel(next, now)}`
  if (e.daysKnown !== 'all') return { primary, secondary: until ? `${until}. ${toCheck}.` : `${toCheck}.`, days: [], closed: null, next: next.toISOString() }

  const days = sessionDays({ ...e, sessions: e.sessions.filter((s) => running || new Date(s) > now) }, now)
  const span = days.length ? Math.round((noon(days.at(-1)!.key).getTime() - noon(days[0].key).getTime()) / DAY) + 1 : 0
  if (days.length < 2) return { primary, secondary: expo ? 'Dernier jour' : 'Dernière séance', days: [], closed: null, next: next.toISOString() }
  return { primary, secondary: `${until}. ${days.length === span ? 'Tous les jours' : 'Pas tous les jours'}.`, days, closed: closedSentence(days, now, expo), next: next.toISOString() }
}

export interface Pause {
  /** « Fermé pour ce soir. » */
  lead: string
  /** « Rouvre mardi 29 décembre à 10 h. » ; null quand le jour n'est pas sûr. */
  rest: string | null
  when: { primary: string; secondary: string } | null
}

/** FIC-007 : la séance du jour est finie, la sortie ne l'est pas. `next` vient des séances ou d'une autre fiche du même lieu. */
export function pauseView(e: Dated, now: Date, next: Date | null): Pause {
  const expo = e.category?.slug === 'expos'
  const tonight = isEvening(now) ? 'ce soir' : 'aujourd’hui'
  const lead = expo ? `Fermé pour ${tonight}.` : `C’est fini pour ${tonight}.`
  if (!next) return { lead, rest: null, when: null }
  const day = dayName(next, now)
  return { lead, rest: `${expo ? 'Rouvre' : 'Prochaine séance'} ${day} à ${formatHour(next)}.`, when: { primary: `${cap(day)}, ${formatHour(next)}`, secondary: expo ? 'Prochaine ouverture' : 'Prochaine séance' } }
}
