/**
 * La lettre Paname : choix des sorties selon les goûts. Des règles, pas d'IA.
 * PUR (aucune base, aucun réseau) : testé dans compose.test.ts, et réutilisé
 * par « Pour toi » (lib/for-you.ts).
 */
import { CATEGORY_BY_SLUG } from '../events/taxonomy'
import { foldText } from '../events/fold'
import { GENRE_BY_SLUG, MUSIC_CATEGORIES, type Tastes } from '../tastes'
import { effectiveEnd, isLongRun } from '../paris-time'
import type { CardEvent } from '../events/types'

/** Sorties d'une période, par origine ; chaque liste est déjà classée par pertinence. */
export interface Pool {
  /** Clés : 'cat:concerts', 'genre:jazz', 'family'. */
  lists: Record<string, CardEvent[]>
}

/** Sans goût choisi : ce qui plaît au plus grand nombre (pas le cinéma, pas les cours). */
export const DEFAULT_CATEGORIES = ['concerts', 'expos', 'theatre', 'spectacles', 'soirees', 'festivals', 'visites', 'danse']

/** Arrondissements limitrophes, pour élargir avant de proposer tout Paris. */
const NEIGHBOURS: Record<number, number[]> = {
  1: [2, 3, 4, 6, 7, 8], 2: [1, 3, 9, 10], 3: [1, 2, 4, 10, 11], 4: [1, 3, 5, 11, 12], 5: [4, 6, 13, 14],
  6: [1, 5, 7, 14, 15], 7: [1, 6, 8, 15, 16], 8: [1, 7, 9, 16, 17], 9: [2, 8, 10, 18], 10: [2, 3, 9, 11, 18, 19],
  11: [3, 4, 10, 12, 20], 12: [4, 11, 13, 20], 13: [5, 12, 14], 14: [5, 6, 13, 15], 15: [6, 7, 14, 16],
  16: [7, 8, 15, 17], 17: [8, 16, 18], 18: [9, 10, 17, 19], 19: [10, 18, 20], 20: [11, 12, 19],
}
const arrName = (n: number) => (n === 1 ? '1er' : `${n}e`)

export function neighbourZones(zones: string[]): string[] {
  const out = new Set(zones)
  for (const z of zones) for (const n of NEIGHBOURS[parseInt(z, 10)] ?? []) out.add(arrName(n))
  return [...out]
}

export type Reach = 'zone' | 'near' | 'paris'

/** Clés des listes à lire pour ces goûts. Des styles sans catégorie valent « concerts ». */
export function poolKeys(t: Tastes): string[] {
  const cats = t.categories.length ? t.categories : t.genres.length ? ['concerts'] : t.family ? [] : DEFAULT_CATEGORIES
  const keys = cats.filter((c) => !(t.genres.length && MUSIC_CATEGORIES.includes(c))).map((c) => `cat:${c}`)
  if (t.genres.length) keys.push(...t.genres.map((g) => `genre:${g}`))
  if (t.family) keys.push('family')
  return [...new Set(keys)]
}

const isFree = (e: CardEvent) => e.priceStatus === 'free' || e.isFree

export function fitsBudget(e: CardEvent, t: Tastes): boolean {
  if (t.budget === 'any') return true
  if (isFree(e)) return true
  if (t.budget === 'free') return false
  const low = Math.min(e.priceMin || e.priceMax, e.priceMax || e.priceMin)
  return e.priceStatus === 'paid' && low > 0 && low <= 2000
}

const inZone = (e: CardEvent, zones: string[]) => !zones.length || (!!e.venue?.arrondissement && zones.includes(e.venue.arrondissement))

/** Même spectacle à deux dates ou venu de deux sources : une seule fois par lettre. */
export function sameOutingKey(e: CardEvent): string {
  const title = foldText(e.title).replace(/[^a-z0-9]+/g, ' ').trim()
  return title || e.id
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

const LIKED: Record<string, string> = {
  concerts: 'les concerts', expos: 'les expos', theatre: 'le théâtre', spectacles: 'les spectacles', danse: 'la danse',
  cinema: 'le cinéma', festivals: 'les festivals', conferences: 'les rencontres', ateliers: 'les ateliers',
  visites: 'les visites', soirees: 'les soirées', sport: 'le sport',
}

/** Pourquoi cette sortie : un fait vérifiable, jamais une promesse. */
export function reasonFor(e: CardEvent, key: string, t: Tastes): string | null {
  const [kind, slug] = key.split(':')
  if (kind === 'genre') return `Parce que tu aimes ${GENRE_BY_SLUG[slug]?.liked ?? 'la musique'}`
  if (kind === 'family') return 'À faire en famille'
  if (t.zones.length && inZone(e, t.zones)) return `Dans ton coin (${e.venue!.arrondissement})`
  if (t.categories.includes(slug)) return `Parce que tu aimes ${LIKED[slug] ?? lower(CATEGORY_BY_SLUG[slug]?.plural ?? '')}`
  if (isFree(e)) return 'Gratuit'
  return null
}

export interface PickOptions {
  max: number
  /** Au plus N par catégorie ; relevé tout seul quand peu de goûts sont choisis. */
  perCategory?: number
  /** Ids et clés déjà pris (lettres précédentes, autres blocs) ; complété au passage. */
  taken: Set<string>
  /** Exiger une photo (les blocs illustrés). */
  withImage?: boolean
  /** Écarte ce qui est déjà terminé à cet instant. */
  now?: Date
}

/**
 * Prend à tour de rôle la meilleure sortie de chaque liste : quelqu'un qui aime
 * les concerts et les expos reçoit des deux, même s'il y a dix fois plus de concerts.
 */
export function pick(pool: Pool, keys: string[], t: Tastes, zones: string[], opts: PickOptions): CardEvent[] {
  const queues = keys.map((k) => ({ key: k, list: pool.lists[k] ?? [], i: 0 }))
  const perCategory = Math.max(opts.perCategory ?? 3, Math.ceil(opts.max / Math.max(1, keys.length)))
  const perVenue = new Map<string, number>()
  const perList = new Map<string, number>()
  const out: CardEvent[] = []
  let moved = true
  while (out.length < opts.max && moved) {
    moved = false
    for (const q of queues) {
      if (out.length >= opts.max) break
      if ((perList.get(q.key) ?? 0) >= perCategory) continue
      while (q.i < q.list.length) {
        const e = q.list[q.i++]
        const same = sameOutingKey(e)
        if (opts.taken.has(e.id) || opts.taken.has(same)) continue
        if (opts.withImage && !e.imageUrl) continue
        if ((q.key.startsWith('genre:') || q.key === 'cat:concerts') && isSeason(e)) continue
        if (opts.now && effectiveEnd(e) <= opts.now) continue
        if (!fitsBudget(e, t) || !inZone(e, zones)) continue
        const venue = e.venue?.slug ?? e.id
        if ((perVenue.get(venue) ?? 0) >= 2) continue
        opts.taken.add(e.id)
        opts.taken.add(same)
        perVenue.set(venue, (perVenue.get(venue) ?? 0) + 1)
        perList.set(q.key, (perList.get(q.key) ?? 0) + 1)
        out.push({ ...e, reason: reasonFor(e, q.key, t) })
        moved = true
        break
      }
    }
  }
  return out
}

/** Comme `pick`, mais élargit aux quartiers voisins puis à tout Paris quand il y a trop peu. */
export function pickWidening(pool: Pool, keys: string[], t: Tastes, min: number, opts: PickOptions): { events: CardEvent[]; reach: Reach } {
  if (!t.zones.length) return { events: pick(pool, keys, t, [], opts), reach: 'paris' }
  const out = pick(pool, keys, t, t.zones, opts)
  if (out.length >= min) return { events: out, reach: 'zone' }
  const near = pick(pool, keys, t, neighbourZones(t.zones), { ...opts, max: opts.max - out.length })
  out.push(...near)
  if (out.length >= min) return { events: out, reach: 'near' }
  out.push(...pick(pool, keys, t, [], { ...opts, max: opts.max - out.length }))
  return { events: out, reach: 'paris' }
}

// ── La lettre ───────────────────────────────────────────────────────────────

export interface LetterPools {
  week: Pool
  month: Pool
  year: Pool
  ending: Pool
}

export interface LetterContent {
  week: CardEvent[]
  /** Les mieux classées de la semaine, dans l'ordre : l'une d'elles ouvre l'objet du mail. */
  lead: CardEvent[]
  /** Jusqu'où on est allé chercher « Ta semaine ». */
  reach: Reach
  month: CardEvent[]
  year: CardEvent[]
  artists: CardEvent[]
  ending: CardEvent[]
  discovery: CardEvent | null
}

export const LETTER_SIZES = { week: 8, month: 4, year: 3, artists: 4, ending: 2 }
/** En dessous, la lettre n'a pas d'intérêt : on ne l'envoie pas. */
export const MIN_LETTER_EVENTS = 4

/** Une « saison » de conservatoire n'est pas un concert : au-delà de 60 jours, pas dans la musique. */
const isSeason = (e: CardEvent) => isLongRun(e) && new Date(e.endDate!).getTime() - new Date(e.startDate).getTime() > 60 * 86400_000
/** Ce qui a un jour et une heure d'abord ; les expositions, visibles n'importe quand, ensuite. */
const datedFirst = (a: CardEvent, b: CardEvent) => Number(isLongRun(a)) - Number(isLongRun(b)) || byDate(a, b)
const byDate = (a: CardEvent, b: CardEvent) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id)

export function composeLetter(pools: LetterPools, t: Tastes, opts: { sentIds?: string[]; artists?: CardEvent[]; now?: Date } = {}): LetterContent {
  const taken = new Set(opts.sentIds ?? [])
  const keys = poolKeys(t)
  const { now } = opts

  // Les artistes suivis d'abord : c'est ce que la personne a demandé le plus précisément.
  const artists: CardEvent[] = []
  for (const e of opts.artists ?? []) {
    const same = sameOutingKey(e)
    if (artists.length >= LETTER_SIZES.artists || taken.has(e.id) || taken.has(same)) continue
    taken.add(e.id)
    taken.add(same)
    artists.push(e)
  }

  const week = pickWidening(pools.week, keys, t, 6, { max: LETTER_SIZES.week, taken, now, withImage: true })
  const ending = pickWidening(pools.ending, keys, t, 1, { max: LETTER_SIZES.ending, taken, now })
  const month = pickWidening(pools.month, keys, t, 3, { max: LETTER_SIZES.month, taken, now, perCategory: 2 })
  // Les grandes dates se passent dans les grandes salles : le quartier ne compte pas.
  const year = pick(pools.year, keys, t, [], { max: LETTER_SIZES.year, taken, now, perCategory: 2 })

  const known = new Set([...t.categories, ...week.events.map((e) => e.category?.slug ?? '')])
  if (t.genres.length) MUSIC_CATEGORIES.forEach((c) => known.add(c))
  const others = DEFAULT_CATEGORIES.filter((c) => !known.has(c)).map((c) => `cat:${c}`)
  const discovery = pick(pools.week, others, { ...t, categories: [], genres: [] }, [], { max: 1, taken, now, withImage: true })[0] ?? null

  return {
    lead: week.events.slice(0, 4),
    week: week.events.sort(datedFirst),
    reach: week.reach,
    month: month.events.sort(byDate),
    year: year.sort(byDate),
    artists: artists.sort(byDate),
    ending: ending.events.sort((a, b) => (a.endDate ?? '').localeCompare(b.endDate ?? '')),
    discovery: discovery ? { ...discovery, reason: null } : null,
  }
}

export function letterEvents(c: LetterContent): CardEvent[] {
  return [...c.week, ...c.month, ...c.year, ...c.artists, ...c.ending, ...(c.discovery ? [c.discovery] : [])]
}
