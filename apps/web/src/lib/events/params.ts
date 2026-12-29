/**
 * URL <-> EventQuery. One scheme for every listing page, so filters survive
 * navigation, sharing and the back button.
 *   ?when=tonight&cat=concerts,theatre&arr=11e&free=1&max=20&mood=entre-amis&q=jazz&lat=..&lng=..&sort=soon
 *   &hour=after-2200 (« après 22 h ») &pres=bastille (à moins de 1,5 km d'une station)
 * Legacy params (date, category, ambiance) are still understood.
 */
import { CATEGORY_BY_SLUG, INTENT_BY_SLUG, TOPIC_RULES, normalizeArrondissement } from './taxonomy'
import { extractSearchFilters } from './search-synonyms'
import { whenFromText } from '../search/when-text'
import { SHORT_HINT, STATION_RADIUS_KM, hourFromParam, hourToParam, readQuery } from '../search/read-query'
import { searchTokens, tooShort } from '../search/tokens'
import { stationBySlug } from '../evening/stations'
import { GENRE_BY_SLUG } from '../tastes'
import type { EventQuery, SortKey } from './types'

type Params = Record<string, string | string[] | undefined> | URLSearchParams

function get(p: Params, key: string): string | undefined {
  if (p instanceof URLSearchParams) return p.get(key) ?? undefined
  const v = p[key]
  return Array.isArray(v) ? v[0] : v
}

const csv = (v: string | undefined) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : [])

const SORTS: SortKey[] = ['relevance', 'soon', 'popular', 'distance', 'ending']

const DAY = /^\d{4}-\d{2}-\d{2}$/

/**
 * `readDates`: read dates written in the search text ("jazz samedi"). Only the
 * Agenda (site and app 2.0) asks for it: the 1.0 app shows no "understood" chip,
 * so its searches keep their text untouched.
 */
export function parseEventParams(p: Params, now: Date = new Date(), opts: { readDates?: boolean } = {}): EventQuery {
  const from = get(p, 'from')
  const to = get(p, 'to')
  let when = get(p, 'when') ?? get(p, 'date') ?? null
  if (!when && from && DAY.test(from)) when = to && DAY.test(to) ? `${from}..${to}` : from
  const zoneParam = get(p, 'zone')
  const zone = zoneParam === 'paris' || zoneParam === 'banlieue' ? zoneParam : null
  const categories = [...csv(get(p, 'cat')), ...csv(get(p, 'category'))].filter((c) => c in CATEGORY_BY_SLUG)
  const arrondissements = csv(get(p, 'arr'))
    .map((a) => normalizeArrondissement(a))
    .filter((a): a is string => Boolean(a))
  const intents = [...csv(get(p, 'mood')), ...csv(get(p, 'ambiance'))].filter((i) => i in INTENT_BY_SLUG)
  let max = Number(get(p, 'max'))
  const lat = Number(get(p, 'lat'))
  const lng = Number(get(p, 'lng'))
  let near =
    Number.isFinite(lat) && Number.isFinite(lng) && lat > 48.5 && lat < 49.2 && lng > 1.9 && lng < 2.9
      ? { lat, lng, radiusKm: Math.min(Math.max(Number(get(p, 'radius')) || 2.5, 0.5), 15) }
      : null
  const sort = get(p, 'sort') as SortKey | undefined
  let q = get(p, 'q')?.trim().slice(0, 120) || null
  let implied = false
  const topics = csv(get(p, 'topic')).filter((t) => t in TOPIC_RULES)
  let free = get(p, 'free') === '1' || get(p, 'free') === 'true'
  let hour = hourFromParam(get(p, 'hour'))
  let station = stationBySlug(get(p, 'pres'))
  const ignored: NonNullable<EventQuery['ignored']> = []
  const typed = q
  const read = opts.readDates && get(p, 'raw') !== '1'
  // « théâtre 11e moins de 20 euros », « après 22 h près de Bastille » → des critères. Ceux
  // choisis dans les filtres l'emportent sur ceux du texte.
  if (q && read) {
    const found = readQuery(q)
    if (found.found) {
      q = found.rest
      if (!arrondissements.length) arrondissements.push(...found.arrondissements)
      if (!(max > 0) && !free && found.maxPrice != null) max = found.maxPrice
      hour ??= found.hour
      if (!near) station ??= found.station
      ignored.push(...found.ignored)
    }
    // "jazz samedi", "Angèle en mars" → a date window (unless one is already chosen).
    if (q && !when) {
      const date = whenFromText(q, now, { criteria: found.found })
      if (date.when) {
        when = date.when
        q = date.rest
      }
    }
  }
  if (station) near = { lat: station.lat, lng: station.lng, radiusKm: STATION_RADIUS_KM }
  const weekByDefault = Boolean(hour && !when)
  // "expo gratuite", "stand up", "enfants" → filters (unless the exact text is asked for).
  if (q && get(p, 'raw') !== '1') {
    const found = extractSearchFilters(q)
    q = found.q
    // Categories chosen in the filters win over those guessed from the text.
    if (!categories.length) {
      categories.push(...found.categories)
      implied = Boolean(found.implied)
    }
    intents.push(...found.intents)
    topics.push(...found.topics)
    free ||= found.free
  }
  // Un mot trop court n'est pas cherché : la page le dit, au lieu de rendre tout l'agenda sans un mot.
  if (q && read) {
    ignored.push(...tooShort(q).map((text) => ({ text, hint: SHORT_HINT })))
    if (!searchTokens(q).length) {
      if (q === typed && !ignored.length) ignored.push({ text: q, hint: 'Ajoute un artiste, un lieu ou un genre.' })
      q = null
    }
  }
  const genres = csv(get(p, 'genre')).filter((g) => g in GENRE_BY_SLUG)
  const excludeCategories = csv(get(p, 'xcat')).filter((c) => c in CATEGORY_BY_SLUG)
  return {
    when: weekByDefault ? 'week' : when,
    categories: [...new Set(categories)].slice(0, 12),
    arrondissements: [...new Set(arrondissements)].slice(0, 20),
    intents: [...new Set(intents)].slice(0, 3),
    topics: [...new Set(topics)].slice(0, 2),
    ...(implied ? { impliedCategories: true } : {}),
    ...(genres.length ? { genres: [...new Set(genres)] } : {}),
    excludeCategories: [...new Set(excludeCategories)].slice(0, 4),
    free,
    maxPrice: Number.isFinite(max) && max > 0 ? Math.min(max, 500) : null,
    near,
    ...(station ? { station: station.slug } : {}),
    ...(hour ? { hour } : {}),
    ...(weekByDefault ? { weekByDefault: true } : {}),
    ...(ignored.length ? { ignored } : {}),
    zone,
    q,
    sort: sort && SORTS.includes(sort) ? sort : undefined,
    cursor: get(p, 'cursor')?.slice(0, 120) || null,
    runsEndingWithinDays: Number(get(p, 'runs')) > 0 ? Math.min(Number(get(p, 'runs')), 400) : null,
  }
}

export function buildEventParams(q: EventQuery): URLSearchParams {
  const s = new URLSearchParams()
  if (q.when && !q.weekByDefault) s.set('when', q.when)
  if (q.categories?.length) s.set('cat', q.categories.join(','))
  if (q.arrondissements?.length) s.set('arr', q.arrondissements.join(','))
  if (q.intents?.length) s.set('mood', q.intents.join(','))
  if (q.topics?.length) s.set('topic', q.topics.join(','))
  if (q.genres?.length) s.set('genre', q.genres.join(','))
  if (q.excludeCategories?.length) s.set('xcat', q.excludeCategories.join(','))
  if (q.free) s.set('free', '1')
  if (q.zone) s.set('zone', q.zone)
  if (q.maxPrice != null && !q.free) s.set('max', String(q.maxPrice))
  if (q.q) s.set('q', q.q)
  if (q.hour) s.set('hour', hourToParam(q.hour))
  if (q.station) s.set('pres', q.station)
  else if (q.near) {
    s.set('lat', q.near.lat.toFixed(4))
    s.set('lng', q.near.lng.toFixed(4))
  }
  if (q.sort && q.sort !== 'relevance') s.set('sort', q.sort)
  if (q.runsEndingWithinDays) s.set('runs', String(q.runsEndingWithinDays))
  return s
}

export function eventsHref(q: EventQuery, path = '/evenements'): string {
  const s = buildEventParams(q).toString()
  return s ? `${path}?${s}` : path
}

/** Number of active filters (for the "Filtres (3)" button). */
export function countFilters(q: EventQuery): number {
  return (
    Number(Boolean(q.when) && !q.weekByDefault) +
    Number(Boolean(q.hour)) +
    (q.categories?.length ?? 0) +
    (q.arrondissements?.length ?? 0) +
    (q.intents?.length ?? 0) +
    (q.topics?.length ?? 0) +
    (q.genres?.length ?? 0) +
    Number(Boolean(q.free)) +
    Number(q.maxPrice != null) +
    Number(Boolean(q.near)) +
    Number(Boolean(q.zone))
  )
}
