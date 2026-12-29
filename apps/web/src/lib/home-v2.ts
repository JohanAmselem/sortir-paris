/**
 * Home of the redesign (site + app 2.0): 6 blocks instead of 11.
 *   Notre choix (window: ce soir / demain / ce week-end) · Par envie ·
 *   Ce week-end · Les grosses dates · Expos du moment.
 */
import 'server-only'
import { bucketNow, diversify, safeQueryEvents } from '@/lib/events/query'
import { buildEventParams } from '@/lib/events/params'
import { spreadOverMonths } from '@/lib/events/big-dates'
import { withReasons } from '@/lib/events/reasons'
import { windowTotals } from '@/lib/agenda'
import { getWindow, nextMonthKeys } from '@/lib/paris-time'
import type { EnvieTile, HomeV2Response, HomeWhen } from '@/lib/api-v2/contract'
import type { CardEvent, EventQuery } from '@/lib/events/types'

export const HOME_WHENS: HomeWhen[] = ['tonight', 'tomorrow', 'weekend', 'night', 'evening']

const ENVIES: Array<Omit<EnvieTile, 'imageUrl'> & { query: EventQuery }> = [
  { slug: 'concerts', label: 'Concerts', query: { categories: ['concerts'] }, params: '' },
  { slug: 'scene', label: 'Théâtre & humour', query: { categories: ['theatre', 'spectacles'] }, params: '' },
  { slug: 'expos', label: 'Expos', query: { categories: ['expos'] }, params: '' },
  { slug: 'soirees', label: 'Soirées', query: { categories: ['soirees'] }, params: '' },
  { slug: 'famille', label: 'En famille', query: { intents: ['en-famille'] }, params: '' },
  { slug: 'gratuit', label: 'Gratuit', query: { free: true }, params: '' },
]

/** Big concerts and shows in the "lieux phares", for the months people book ahead. */
const BIG_DATES_MONTHS = 6
const BIG_DATES_CATEGORIES = ['concerts', 'spectacles', 'festivals']

/** « Notre choix » : 5 cartes, trois visibles sur ordinateur. */
const PICKS = 5
const firstUp = (list: CardEvent[]) => [...list].sort((a, b) => a.startDate.localeCompare(b.startDate))

/** « À réserver tôt » : billetteries qui ouvrent et grosses dates, sans doublon, par date. */
export function bookEarly(toBook: CardEvent[], bigDates: CardEvent[], max = 12): CardEvent[] {
  const opening = toBook.slice(0, 6)
  const known = new Set(opening.map((e) => e.id))
  return firstUp([...opening, ...bigDates.filter((e) => !known.has(e.id)).slice(0, max - opening.length)])
}

/** One photo per tile, never the same photo on two tiles. */
export function pickEnvieImages(lists: Array<Array<{ imageUrl: string | null }>>): Array<string | null> {
  const used = new Set<string>()
  return lists.map((list) => {
    const hit = list.find((e) => e.imageUrl && !used.has(e.imageUrl))?.imageUrl ?? null
    if (hit) used.add(hit)
    return hit
  })
}

export async function getHomeV2(when: HomeWhen, near: { lat: number; lng: number } | null = null): Promise<HomeV2Response> {
  const now = bucketNow()
  // Une sélection ne propose rien de complet ni de billetterie morte ; les listes, elles, montrent tout.
  const base: EventQuery = { withImage: true, oneOffOnly: true, excludeCategories: ['cinema'], bookable: true }
  const pickQ: EventQuery = { ...base, notStarted: when !== 'night' }
  const nearQ = near ? { near: { ...near, radiusKm: 3 } } : {}

  // Next months, from the one after the current month.
  const bigMonths = nextMonthKeys(BIG_DATES_MONTHS + 1, now).slice(1)
  const bigBase: EventQuery = { ...base, signatureOnly: true, categories: BIG_DATES_CATEGORIES, excludeCategories: [], limit: 30 }
  const [picksPage, totals, weekendPage, exposPage, envies, bigPages] = await Promise.all([
    safeQueryEvents({ ...pickQ, ...nearQ, when, limit: 30 }),
    windowTotals(when),
    safeQueryEvents({ ...base, when: 'weekend', limit: 30 }),
    safeQueryEvents({ categories: ['expos'], when: 'month', runsEndingWithinDays: 400, withImage: true, limit: 12 }),
    Promise.all(ENVIES.map((e) => safeQueryEvents({ ...e.query, withImage: true, when: 'week', limit: 6 }))),
    Promise.all(bigMonths.map((m) => safeQueryEvents({ ...bigBase, when: m }))),
  ])

  // Une lecture en échec ne doit pas passer pour « plus rien ce soir ».
  if (picksPage.error) throw new Error('home listing failed')
  // Peu de sorties avec photo en fin de soirée : on complète avec celles qui n'en ont pas.
  const extra =
    picksPage.events.length < 3 && totals.count > picksPage.events.length
      ? (await safeQueryEvents({ ...pickQ, ...nearQ, withImage: false, when, limit: 12 })).events.filter((e) => !picksPage.events.some((p) => p.id === e.id))
      : []
  const tonight = diversify([...picksPage.events, ...extra], PICKS)
  // Tard le soir, il ne reste presque rien à commencer : on complète avec les premières sorties de demain.
  const next =
    when === 'tonight' && tonight.length < PICKS
      ? (await safeQueryEvents({ ...pickQ, ...nearQ, when: 'tomorrow', limit: 30 })).events.filter((e) => !tonight.some((p) => p.id === e.id))
      : []
  const picks = withReasons([...tonight, ...firstUp(diversify(next, PICKS - tonight.length))], now)
  const picksTitle = when === 'night' ? 'Encore ouvert' : tonight.length === picks.length ? 'Notre choix' : tonight.length ? 'Ce soir et demain' : 'Demain à Paris'
  const shown = new Set(picks.map((e) => e.id))
  const weekend = diversify(weekendPage.events.filter((e) => !shown.has(e.id)), 10)
  const bigDates = spreadOverMonths(
    bigPages.map((p) => p.events.filter((e) => e.priceStatus !== 'free')),
    12
  )

  return {
    generatedAt: now.toISOString(),
    when,
    whenLabel: getWindow(when, now).label,
    count: totals.count,
    ongoing: totals.ongoing,
    picks,
    picksTitle,
    envies: pickEnvieImages(envies.map((p) => p.events)).map((imageUrl, i) => ({
      slug: ENVIES[i].slug,
      label: ENVIES[i].label,
      params: buildEventParams(ENVIES[i].query).toString(),
      imageUrl,
    })),
    weekend,
    bigDates,
    expos: diversify(exposPage.events, 8),
  }
}
