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

/** Des mots qui ne distinguent rien dans un titre. */
const COMMON = new Set(['concert', 'concerts', 'soiree', 'soirees', 'spectacle', 'spectacles', 'live', 'show', 'paris', 'grand', 'grande', 'nouvel', 'nouvelle', 'avec', 'des', 'les', 'une', 'pour', 'sur', 'aux'])
/**
 * Une date annoncée par deux sources sous deux titres (le réveillon d'un club) : même lieu, même minute, mêmes mots distinctifs.
 * Deux spectacles à la même heure dans un lieu à plusieurs salles restent deux sorties.
 */
function sameDateKey(e: CardEvent): string | null {
  if (!e.timeKnown || !e.venue?.slug) return null
  const place = new Set(foldText(e.venue.name).split(/[^a-z0-9]+/))
  const words = foldText(e.title).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^20\d\d$/.test(w) && !COMMON.has(w) && !place.has(w))
  return words.length ? `${e.venue.slug}@${e.startDate}#${[...new Set(words)].sort().join(' ')}` : null
}
const keysOf = (e: CardEvent) => [e.id, sameOutingKey(e), sameDateKey(e)].filter((k): k is string => k !== null)
/** Déjà pris, sous ce numéro, ce titre ou cette date. */
const has = (taken: Set<string>, e: CardEvent) => keysOf(e).some((k) => taken.has(k))
const take = (taken: Set<string>, e: CardEvent) => keysOf(e).forEach((k) => taken.add(k))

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
        if (has(opts.taken, e)) continue
        if (opts.withImage && !e.imageUrl) continue
        if ((q.key.startsWith('genre:') || q.key === 'cat:concerts') && isSeason(e)) continue
        if (opts.now && effectiveEnd(e) <= opts.now) continue
        if (!fitsBudget(e, t) || !inZone(e, zones)) continue
        const venue = e.venue?.slug ?? e.id
        if ((perVenue.get(venue) ?? 0) >= 2) continue
        take(opts.taken, e)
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
  /** Jusqu'à la lettre suivante : 7 jours, 14 jours ou le mois. */
  period: Pool
  /** Les quatre semaines d'après. */
  next: Pool
  year: Pool
  ending: Pool
}

export interface LetterContent {
  period: CardEvent[]
  /** Les mieux classées de la période, dans l'ordre : l'une d'elles ouvre l'objet du mail. */
  lead: CardEvent[]
  /** Jusqu'où on est allé chercher « Ta semaine ». */
  reach: Reach
  next: CardEvent[]
  year: CardEvent[]
  /** Nouvelles dates des lieux et des artistes suivis : elles ouvrent la lettre. */
  followed: CardEvent[]
  ending: CardEvent[]
  discovery: CardEvent | null
}

/** Le même nombre de sorties à tous les rythmes : une lettre mensuelle ne doit pas s'allonger. */
export const LETTER_SIZES = { period: 8, next: 4, year: 3, followed: 4, ending: 2 }
/** En dessous, la lettre n'a pas d'intérêt : on ne l'envoie pas. */
export const MIN_LETTER_EVENTS = 4

/** Une « saison » de conservatoire n'est pas un concert : au-delà de 60 jours, pas dans la musique. */
const isSeason = (e: CardEvent) => isLongRun(e) && new Date(e.endDate!).getTime() - new Date(e.startDate).getTime() > 60 * 86400_000
/** Ce qui a un jour et une heure d'abord ; les expositions, visibles n'importe quand, ensuite. */
const datedFirst = (a: CardEvent, b: CardEvent) => Number(isLongRun(a)) - Number(isLongRun(b)) || byDate(a, b)
const byDate = (a: CardEvent, b: CardEvent) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id)

export function composeLetter(pools: LetterPools, t: Tastes, opts: { sentIds?: string[]; followed?: CardEvent[]; now?: Date } = {}): LetterContent {
  const taken = new Set(opts.sentIds ?? [])
  const keys = poolKeys(t)
  const { now } = opts

  // Les lieux et les artistes suivis d'abord : c'est ce que la personne a demandé le plus précisément.
  const followed: CardEvent[] = []
  for (const e of opts.followed ?? []) {
    if (followed.length >= LETTER_SIZES.followed || has(taken, e)) continue
    take(taken, e)
    followed.push(e)
  }

  const period = pickWidening(pools.period, keys, t, 6, { max: LETTER_SIZES.period, taken, now, withImage: true })
  const ending = pickWidening(pools.ending, keys, t, 1, { max: LETTER_SIZES.ending, taken, now })
  const next = pickWidening(pools.next, keys, t, 3, { max: LETTER_SIZES.next, taken, now, perCategory: 2 })
  // Les grandes dates se passent dans les grandes salles : le quartier ne compte pas.
  const year = pick(pools.year, keys, t, [], { max: LETTER_SIZES.year, taken, now, perCategory: 2 })

  const known = new Set([...t.categories, ...period.events.map((e) => e.category?.slug ?? '')])
  if (t.genres.length) MUSIC_CATEGORIES.forEach((c) => known.add(c))
  const others = DEFAULT_CATEGORIES.filter((c) => !known.has(c)).map((c) => `cat:${c}`)
  const discovery = pick(pools.period, others, { ...t, categories: [], genres: [] }, [], { max: 1, taken, now, withImage: true })[0] ?? null

  return {
    lead: period.events.slice(0, 4),
    period: period.events.sort(datedFirst),
    reach: period.reach,
    next: next.events.sort(byDate),
    year: year.sort(byDate),
    followed: followed.sort(byDate),
    ending: ending.events.sort((a, b) => (a.endDate ?? '').localeCompare(b.endDate ?? '')),
    discovery: discovery ? { ...discovery, reason: null } : null,
  }
}

export function letterEvents(c: LetterContent): CardEvent[] {
  return [...c.period, ...c.next, ...c.year, ...c.followed, ...c.ending, ...(c.discovery ? [c.discovery] : [])]
}
