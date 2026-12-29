/**
 * « Trois choix pour ce soir » : trois sorties différentes, chacune avec une
 * raison vraie. Pur : partagé par la route, la page et les tests.
 *
 * Les trajets sont estimés depuis la distance ; la fin est celle de la source
 * quand elle la donne (concerts 4 sur 10, théâtre 1 sur 10), sinon une durée
 * habituelle. L'écran le dit (≈) : jamais « rentré à 20 h 42 ».
 */
import { formatHour } from '../agenda-view'
import { formatPrice } from '../format'
import { isLongRun, parisDate, parisNightDay, parisParts } from '../paris-time'
import { venueCapacity } from '../venue-capacity'
import { kmBetween, type Station } from './stations'
import type { EveningChoice, EveningUnlock } from '../api-v2/contract'
import type { CardEvent } from '../events/types'

export type { EveningChoice }

export const BUDGETS = [
  { id: 'gratuit', label: 'Gratuit' },
  { id: '20', label: '20 €' },
  { id: '25', label: '25 €' },
  { id: '40', label: '40 €' },
  { id: 'tous', label: 'Libre' },
] as const
export type BudgetId = (typeof BUDGETS)[number]['id']

export const BACK_TIMES = [
  { id: '2100', label: '21 h' },
  { id: '2230', label: '22 h 30' },
  { id: '2330', label: '23 h 30' },
  { id: '0030', label: '0 h 30' },
  { id: 'libre', label: 'Libre' },
] as const
export type BackId = (typeof BACK_TIMES)[number]['id']

/** « On part à » : maintenant, ou une demi-heure ronde de la soirée. */
export const LEAVE_TIMES = ['1700', '1730', '1800', '1830', '1900', '1930', '2000', '2030', '2100', '2130', '2200', '2230', '2300'] as const
export type LeaveId = 'maintenant' | (typeof LEAVE_TIMES)[number]
export const PEOPLE = [1, 2, 3, 4, 5, 6] as const

/** L'avance comptée avant le début, et le temps de sortir de la salle. */
export const MARGIN_MIN = 10

/** Ce que la personne a demandé. */
export interface EveningCriteria {
  station: Station
  budget: BudgetId
  back: BackId
  leave: LeaveId
}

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
  // Une sortie qui se rejoue : la fin de la période n'est pas celle de ce soir (TRO-005).
  if (e.session?.minutes) return { at: new Date(start + e.session.minutes * MIN), known: true }
  // 23 h 59 : une date sans heure, pas une fin.
  if (e.endDate && !(parisParts(new Date(e.endDate)).hour === 23 && parisParts(new Date(e.endDate)).minute === 59)) {
    const length = new Date(e.endDate).getTime() - start
    // Sous une demi-heure ou au-delà de 9 h, ce n'est pas la fin d'une soirée.
    if (length >= 30 * MIN && length <= 9 * HOUR) return { at: new Date(e.endDate), known: true }
  }
  if (e.category?.slug === 'soirees') return { at: null, known: false }
  return { at: new Date(start + (USUAL[e.category?.slug ?? ''] ?? 120) * MIN), known: false }
}

/** Une heure du soir de `day` ; après minuit, c'est la nuit qui suit. */
function eveningTime(hhmm: string, day: Date): Date {
  const d = parisNightDay(day)
  const h = Number(hhmm.slice(0, 2))
  return parisDate(d.year, d.month, d.day + (h < 4 ? 1 : 0), h, Number(hhmm.slice(2)))
}

/** L'heure de retour demandée, le soir de `day` (0 h 30 : la nuit qui suit). */
export const backDate = (back: BackId, day: Date): Date | null => (back === 'libre' ? null : eveningTime(back, day))
export const leaveDate = (leave: LeaveId, day: Date): Date | null => (leave === 'maintenant' ? null : eveningTime(leave, day))

/** Les heures de départ encore possibles ce soir. */
export const leaveOptions = (now: Date): LeaveId[] => ['maintenant', ...LEAVE_TIMES.filter((t) => eveningTime(t, now) > now)]

/** « 19 h 30 », « Maintenant ». */
export const leaveLabel = (t: LeaveId): string => (t === 'maintenant' ? 'Maintenant' : `${Number(t.slice(0, 2))} h${t.endsWith('00') ? '' : ` ${t.slice(2)}`}`)

/** Ce qu'on a demandé, sur une ligne : « République · 19 h · 40 € · rentrés avant 23 h 30 ». */
export function askedLine(from: string, leave: LeaveId, budget: BudgetId, back: BackId): string {
  return [
    from,
    leaveLabel(leave).toLowerCase(),
    budget === 'tous' ? null : budget === 'gratuit' ? 'gratuit' : `${budget} €`,
    back === 'libre' ? null : `rentrés avant ${BACK_TIMES.find((b) => b.id === back)!.label}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** « Dans mon budget » : le prix affiché, celui d'une personne. Un prix inconnu n'y entre pas. */
export function fitsBudget(e: CardEvent, budget: BudgetId): boolean {
  if (budget === 'tous') return true
  if (e.priceStatus === 'free') return true
  if (budget === 'gratuit' || e.priceStatus !== 'paid') return false
  return (e.priceMin > 0 ? e.priceMin : e.priceMax) <= Number(budget) * 100
}

/** Le calcul montré sur la carte (TRO-001) : dernier départ, début, fin, retour. */
export function timeline(c: EveningChoice): { leave: Date; start: Date; end: Date | null; endKnown: boolean; back: Date | null } {
  const start = new Date(c.event.startDate)
  const end = c.endsAt ? new Date(c.endsAt) : null
  return {
    leave: new Date(start.getTime() - (c.travelMin + MARGIN_MIN) * MIN),
    start,
    end,
    endKnown: c.endKnown,
    back: end && new Date(end.getTime() + (MARGIN_MIN + c.travelMin) * MIN),
  }
}

/** Le temps passe après la recherche : « Trop juste : 5 min d’avance », ou `null` tant que ça tient. */
export function tightLabel(c: EveningChoice, now: Date): string | null {
  const early = Math.floor((new Date(c.event.startDate).getTime() - now.getTime()) / MIN) - c.travelMin
  if (early >= MARGIN_MIN) return null
  return early > 0 ? `Trop juste : ${early} min d’avance` : 'Trop tard : ça commence avant ton arrivée'
}

/** Un stage, un abonnement ou un cycle engage plusieurs jours : pas une sortie de ce soir. */
const NOT_AN_EVENING = /^[^a-zà-ÿ]*(pass|stages?|abonnements?|formations?|cycle)(?![a-zà-ÿ])/i

/** Les sorties possibles, la meilleure d'abord. `list` arrive classée par intérêt. */
export function rankEvening(list: CardEvent[], opts: EveningCriteria & { now: Date }): EveningChoice[] {
  const { station, budget, back, leave, now } = opts
  return list
    .flatMap((event, i) => {
      // Une sortie qui se rejoue n'entre que si sa séance de ce soir est confirmée par la source.
      if ((isLongRun(event) && !event.session) || NOT_AN_EVENING.test(event.title) || !event.timeKnown || event.venue?.lat == null || event.venue.lng == null) return []
      if (!fitsBudget(event, budget)) return []
      const start = new Date(event.startDate)
      const travelMin = travelMinutes(kmBetween(station, { lat: event.venue.lat, lng: event.venue.lng }))
      const from = Math.max(now.getTime(), leaveDate(leave, start)?.getTime() ?? 0)
      const end = eventEnd(event)
      const choice: EveningChoice = {
        // La carte parle de ce soir, pas de la période entière.
        event: event.session ? { ...event, endDate: end.known ? end.at!.toISOString() : null } : event,
        travelMin,
        endsAt: end.at?.toISOString() ?? null,
        endKnown: end.known,
      }
      const t = timeline(choice)
      if (t.leave.getTime() < from) return []
      const limit = backDate(back, start)
      if (limit && (!t.back || t.back > limit)) return []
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

/** « Changer celle-ci » : les sorties affichées et celles déjà vues ; `null` s'il n'y a rien d'autre. */
export function changeOne(pool: EveningChoice[], shown: EveningChoice[], seen: string[], i: number): { shown: EveningChoice[]; seen: string[] } | null {
  const kept = shown.filter((_, k) => k !== i)
  let known = seen
  let next = nextChoice(pool, kept, new Set(known))
  if (!next) {
    // Tout a été montré : on repart du début, sans remettre celle qu'on vient de refuser.
    known = shown.map((c) => c.event.id)
    next = nextChoice(pool, kept, new Set(known))
  }
  return next && { shown: shown.map((c, k) => (k === i ? next : c)), seen: [...known, next.event.id] }
}

const ONLY: Record<string, string> = {
  concerts: 'Le seul concert', theatre: 'La seule pièce', spectacles: 'Le seul spectacle', danse: 'La seule danse', soirees: 'La seule soirée',
  conferences: 'La seule conférence', visites: 'La seule visite', ateliers: 'Le seul atelier', festivals: 'Le seul festival', sport: 'Le seul rendez-vous sportif',
}

/**
 * Une raison par sortie, qui compare les propositions entre elles et se vérifie sur les cartes
 * (TRO-004). `null` quand rien ne les distingue : mieux vaut se taire.
 */
export function comparedReasons(shown: EveningChoice[]): Array<string | null> {
  if (shown.length < 2) return shown.map(() => null)
  const among = shown.length === 3 ? 'des trois' : 'des deux'
  const length = (c: EveningChoice) => (c.endsAt ? new Date(c.endsAt).getTime() - new Date(c.event.startDate).getTime() : Infinity)
  const back = (c: EveningChoice) => timeline(c).back?.getTime() ?? Infinity
  const size = (c: EveningChoice) => venueCapacity(c.event.venue?.name)
  return shown.map((c) => {
    const others = shown.filter((o) => o !== c)
    const least = (of: (x: EveningChoice) => number) => others.every((o) => of(c) < of(o))
    if (c.event.priceStatus === 'free' && others.every((o) => o.event.priceStatus !== 'free')) {
      // Un prix inconnu pourrait être gratuit aussi.
      if (others.every((o) => o.event.priceStatus === 'paid')) return 'La seule gratuite'
    }
    if (c.endKnown && least(length)) return `La plus courte : fini à ${formatHour(new Date(c.endsAt!))}`
    const mine = size(c)
    if (mine && others.every((o) => { const s = size(o); return s != null && s < mine })) return `Le plus grand lieu ${among}`
    if (least((x) => x.travelMin)) return 'La plus proche'
    if (least(back) && c.endKnown) return 'Le retour le plus tôt'
    return others.every((o) => cat(o) !== cat(c)) ? (ONLY[cat(c)] ?? null) : null
  })
}

const LATER = (label: string) => (label === 'Libre' ? 'sans heure de retour' : `rentré avant ${label}`)
const PRICE = (id: BudgetId) => (id === 'gratuit' ? 'Gratuit' : id === 'tous' ? 'Sans limite de prix' : `${id} € maximum`)

/**
 * Moins de trois sorties : le plus petit changement, d'un seul critère, qui en donne davantage, avec
 * le nombre qu'on verra (TRO-003). Demain n'est pas compté : « voir ».
 */
export function unlocks(list: CardEvent[], asked: EveningCriteria, when: 'tonight' | 'tomorrow', now: Date): EveningUnlock[] {
  const count = (c: EveningCriteria) => pickThree(rankEvening(list, { ...c, now })).length
  const have = count(asked)
  if (have >= 3) return []
  const out: EveningUnlock[] = []
  const several = (o: Partial<EveningCriteria>, label: string) => {
    const n = count({ ...asked, ...o })
    if (n > have) out.push({ label, count: n, budget: o.budget ?? asked.budget, back: o.back ?? asked.back, leave: o.leave ?? asked.leave, when })
    return n > have
  }
  BUDGETS.slice(BUDGETS.findIndex((b) => b.id === asked.budget) + 1).some((b) => several({ budget: b.id }, asked.back === 'libre' ? PRICE(b.id) : `${PRICE(b.id)}, même heure`))
  BACK_TIMES.slice(BACK_TIMES.findIndex((b) => b.id === asked.back) + 1).some((b) => several({ back: b.id }, asked.budget === 'tous' ? LATER(b.label).replace(/^./, (x) => x.toUpperCase()) : `${asked.budget === 'gratuit' ? 'Gratuit' : `${asked.budget} €`}, ${LATER(b.label)}`))
  if (asked.leave !== 'maintenant') several({ leave: 'maintenant' }, when === 'tomorrow' ? 'Partir plus tôt' : 'Partir maintenant')
  if (when === 'tonight') out.push({ label: 'Mêmes critères, demain soir', count: null, budget: asked.budget, back: asked.back, leave: asked.leave, when: 'tomorrow' })
  return out
}

/** « Rien de gratuit qui finit à temps ce soir ». */
export function nothingTitle(budget: BudgetId, back: BackId, when: 'tonight' | 'tomorrow'): string {
  const price = budget === 'gratuit' ? ' de gratuit' : budget === 'tous' ? '' : ` à ${budget} € ou moins`
  const late = back === 'libre' ? (budget === 'tous' ? ' à rejoindre à temps' : '') : ' qui finit à temps'
  return `Rien${price}${late} ${when === 'tomorrow' ? 'demain soir' : 'ce soir'}`
}

/**
 * « dès 15 € par personne · dès 30 € à 2 » (TRO-002) ; `null` si le prix manque, ou s'il est déjà pour le groupe.
 * `short`, pour le téléphone : « dès 15 €, 30 € à 2 ».
 */
export function priceForPeople(e: CardEvent, people: number, short = false): string | null {
  const price = formatPrice(e)
  if (people < 2 || price.tone !== 'paid' || e.priceGroup) return null
  const from = e.priceFrom || (e.priceMin > 0 && e.priceMin < e.priceMax) ? 'dès ' : ''
  const cents = e.priceMin > 0 ? e.priceMin : e.priceMax
  const euros = (c: number) => (c % 100 ? `${(c / 100).toFixed(2).replace('.', ',')} €` : `${c / 100} €`)
  if (short) return `${from}${euros(cents)}, ${euros(cents * people)} à ${people}`.replace(/(\d) €|(dès|à) /g, (m) => m.replace(' ', '\u00a0'))
  return `${from}${euros(cents)} par personne · ${from}${euros(cents * people)} à ${people}`
}
