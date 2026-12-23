/**
 * « Trois choix pour ce soir » : trois sorties différentes, chacune avec une
 * raison vraie. Pur : partagé par la route, la page et les tests.
 *
 * Les trajets sont estimés depuis la distance ; la fin est celle de la source
 * quand elle la donne (concerts 4 sur 10, théâtre 1 sur 10), sinon une durée
 * habituelle. L'écran le dit : jamais « rentré à 20 h 42 ».
 */
import { isLongRun, parisDate, parisNightDay, parisParts } from '../paris-time'
import { kmBetween, type Station } from './stations'
import type { EveningChoice } from '../api-v2/contract'
import type { CardEvent } from '../events/types'

export type { EveningChoice }

export const BUDGETS = [
  { id: 'gratuit', label: 'Gratuit' },
  { id: '20', label: '20 €' },
  { id: '40', label: '40 €' },
  { id: 'tous', label: 'Libre' },
] as const
export type BudgetId = (typeof BUDGETS)[number]['id']

export const BACK_TIMES = [
  { id: '2230', label: '22 h 30' },
  { id: '2330', label: '23 h 30' },
  { id: '0030', label: '0 h 30' },
  { id: 'libre', label: 'Libre' },
] as const
export type BackId = (typeof BACK_TIMES)[number]['id']

const MIN = 60_000
const HOUR = 60 * MIN

/** Durées habituelles (minutes) quand la source ne dit pas la fin. */
const USUAL: Record<string, number> = { concerts: 150, theatre: 90, spectacles: 90, danse: 90, conferences: 90, visites: 90, ateliers: 120, festivals: 240, sport: 120, expos: 90 }

/** À pied jusqu'à 1,2 km, sinon les transports : attente et marche comprises. */
export function travelMinutes(km: number): number {
  const road = km * 1.3
  const min = km <= 1.2 ? road * 12.5 : 12 + road * 3.6
  return Math.max(5, Math.ceil(min / 5) * 5)
}

export function eventEnd(e: CardEvent): { at: Date | null; known: boolean } {
  const start = new Date(e.startDate).getTime()
  if (e.endDate) {
    const length = new Date(e.endDate).getTime() - start
    // Sous une demi-heure ou au-delà de 9 h, ce n'est pas la fin d'une soirée.
    if (length >= 30 * MIN && length <= 9 * HOUR) return { at: new Date(e.endDate), known: true }
  }
  if (e.category?.slug === 'soirees') return { at: null, known: false }
  return { at: new Date(start + (USUAL[e.category?.slug ?? ''] ?? 120) * MIN), known: false }
}

/** L'heure de retour demandée, le soir de `day` (0 h 30 : la nuit qui suit). */
export function backDate(back: BackId, day: Date): Date | null {
  if (back === 'libre') return null
  const d = parisNightDay(day)
  const h = Number(back.slice(0, 2))
  return parisDate(d.year, d.month, d.day + (h < 4 ? 1 : 0), h, Number(back.slice(2)))
}

export function reasonsFor(e: CardEvent, travelMin: number, end: { at: Date | null; known: boolean }): string[] {
  const out: string[] = []
  if (travelMin <= 15) out.push('Tout près')
  if (e.priceStatus === 'free') out.push('Gratuit')
  else if (e.priceStatus === 'paid' && e.priceMax >= 300 && e.priceMax <= 1500) out.push('Moins de 15 €')
  if (e.venue?.signature) out.push('Une grande salle')
  if (end.known && end.at && parisParts(end.at).hour < 22 && parisParts(end.at).hour >= 18) out.push('Finit tôt')
  if (e.saveCount >= 3) out.push(`Gardée par ${e.saveCount} membres`)
  if (e.isNew) out.push('Tout juste annoncée')
  if (e.category) out.push(e.category.name)
  return out
}

/** Un stage, un abonnement ou un cycle engage plusieurs jours : pas une sortie de ce soir. */
const NOT_AN_EVENING = /^[^a-zà-ÿ]*(pass|stages?|abonnements?|formations?|cycle)(?![a-zà-ÿ])/i

/** Les sorties possibles, la meilleure d'abord. `list` arrive classée par intérêt. */
export function rankEvening(list: CardEvent[], opts: { station: Station; back: BackId; now: Date }): EveningChoice[] {
  const { station, back, now } = opts
  return list
    .flatMap((event, i) => {
      if (isLongRun(event) || NOT_AN_EVENING.test(event.title) || !event.timeKnown || event.venue?.lat == null || event.venue.lng == null) return []
      const start = new Date(event.startDate)
      const travelMin = travelMinutes(kmBetween(station, { lat: event.venue.lat, lng: event.venue.lng }))
      if (start.getTime() < now.getTime() + travelMin * MIN) return []
      const end = eventEnd(event)
      const limit = backDate(back, start)
      if (limit && (!end.at || end.at.getTime() + travelMin * MIN > limit.getTime())) return []
      const choice: EveningChoice = { event, travelMin, endsAt: end.at?.toISOString() ?? null, endKnown: end.known, reasons: reasonsFor(event, travelMin, end) }
      return [{ choice, cost: i * 0.5 + travelMin * 0.6 + (event.priceStatus === 'unknown' ? 8 : 0) }]
    })
    .sort((a, b) => a.cost - b.cost)
    .map((x) => x.choice)
}

const cat = (c: EveningChoice) => c.event.category?.slug ?? ''
const place = (c: EveningChoice) => c.event.venue?.slug ?? c.event.id

/** La prochaine sortie jamais montrée, d'un autre genre et d'un autre lieu que celles gardées. */
export function nextChoice(pool: EveningChoice[], kept: EveningChoice[], seen: ReadonlySet<string>): EveningChoice | null {
  const fresh = pool.filter((c) => !seen.has(c.event.id) && !kept.some((k) => place(k) === place(c) || k.event.title.toLowerCase() === c.event.title.toLowerCase()))
  return fresh.find((c) => !kept.some((k) => cat(k) === cat(c))) ?? fresh[0] ?? null
}

export function pickThree(pool: EveningChoice[]): EveningChoice[] {
  const out: EveningChoice[] = []
  const seen = new Set<string>()
  while (out.length < 3) {
    const c = nextChoice(pool, out, seen)
    if (!c) break
    out.push(c)
    seen.add(c.event.id)
  }
  return out
}

/** Une raison par sortie, différente des autres quand c'est possible. */
export function distinctReasons(choices: EveningChoice[]): Array<string | null> {
  const used = new Set<string>()
  return choices.map((c) => {
    const r = c.reasons.find((x) => !used.has(x)) ?? c.reasons[0] ?? null
    if (r) used.add(r)
    return r
  })
}
