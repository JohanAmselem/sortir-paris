/**
 * The Agenda: one listing for "everything to come", sorted by date, with the
 * month and day counters, the long runs shown apart, and — when the person typed
 * something — the matching artists and venues. Used by /agenda (site) and
 * /api/v2/agenda (app 2.0).
 */
import 'server-only'
import { closestArtist, suggestArtists } from '@/lib/member/artists'
import { getSuggestions } from '@/lib/events/suggest'
import { getDayCounts, getMonthCounts } from '@/lib/events/calendar'
import { parseEventParams } from '@/lib/events/params'
import { safeQueryEvents } from '@/lib/events/query'
import { formatMonthChip, resolveWindow } from '@/lib/paris-time'
import { stationBySlug } from '@/lib/evening/stations'
import { hourLabel, hourToParam } from '@/lib/search/read-query'
import { correctTypo } from '@/lib/search/typos'
import { emptyTitle, relaxations } from '@/lib/agenda-empty'
import { agendaState, withParam, withoutCinema } from '@/lib/agenda-view'
import type { AgendaResponse, AgendaUnderstood } from '@/lib/api-v2/contract'
import type { EventQuery } from '@/lib/events/types'

type Params = Record<string, string | string[] | undefined> | URLSearchParams

export const AGENDA_PAGE = 30

const param = (p: Params, k: string) => (p instanceof URLSearchParams ? p.get(k) : (Array.isArray(p[k]) ? p[k]?.[0] : (p[k] as string | undefined)) ?? null)

/** `affiche=1`: the list of what is already running (exhibitions, plays in season). */
export function isAfficheMode(params: Params): boolean {
  return param(params, 'affiche') === '1'
}

/**
 * The listing query behind an Agenda URL.
 *   Day list: everything that STARTS in the period, runs included (68 % of plays
 *   are runs: a play opening on 3 March is listed on 3 March).
 *   « À l'affiche » (affiche=1, and the block above the list): what already runs.
 */
export function agendaQuery(params: Params, now: Date = new Date()): EventQuery {
  const q = parseEventParams(params, now, { readDates: true })
  if (isAfficheMode(params)) return { ...q, runsOnly: true, ongoingOnly: true, sort: q.near ? 'distance' : 'ending' }
  // La nuit, on cherche justement ce qui a déjà commencé.
  const night = resolveWindow(q.when, now)?.key === 'night'
  // Autour d'une station, on garde l'ordre des dates : la distance ne sert qu'à « près de moi ».
  return { ...q, sort: q.near && !q.station ? 'distance' : 'soon', ...(night ? {} : { excludeOngoing: true }) }
}

function understand(query: EventQuery, whenLabel: string | null, text: string | null): AgendaUnderstood {
  const station = stationBySlug(query.station)
  return {
    when: query.weekByDefault ? null : (query.when ?? null),
    whenLabel: query.weekByDefault ? null : whenLabel,
    text,
    categories: query.categories ?? [],
    free: Boolean(query.free),
    ...(query.impliedCategories ? { impliedCategories: true } : {}),
    ...(query.genres?.length ? { genres: query.genres } : {}),
    ...(query.topics?.length ? { topics: query.topics } : {}),
    ...(query.intents?.length ? { intents: query.intents } : {}),
    ...(query.arrondissements?.length ? { arrondissements: query.arrondissements } : {}),
    ...(query.maxPrice != null && !query.free ? { maxPrice: query.maxPrice } : {}),
    ...(query.hour ? { hour: { param: hourToParam(query.hour), label: hourLabel(query.hour) } } : {}),
    ...(station ? { station: { slug: station.slug, name: station.name, label: `à moins de 1,5\u00a0km de ${station.name}` } } : {}),
    ...(query.weekByDefault ? { weekByDefault: true } : {}),
    ...(query.ignored?.length ? { ignored: query.ignored } : {}),
  }
}

const safe = async <T>(p: Promise<T>, fallback: T, label: string): Promise<T> => {
  try {
    return await p
  } catch (err) {
    console.error(`[agenda] ${label} failed`, err)
    return fallback
  }
}

interface AgendaOptions {
  limit?: number
  offset?: number
  /** L'écran sait dire « Résultats pour « concert » » : sans cela, on ne corrige rien. */
  explain?: boolean
}

/** L'Agenda, et quand il est vide : une faute de frappe corrigée, sinon ce qu'on peut changer. */
export async function getAgenda(params: Params, opts: AgendaOptions = {}): Promise<AgendaResponse> {
  const body = await readAgenda(params, opts)
  if (body.total !== 0 || body.ongoingTotal || !opts.explain || isAfficheMode(params)) return body

  const typed = param(params, 'q')?.trim() ?? ''
  const asIs = param(params, 'raw') === '1'
  const u = body.understood
  if (u.text && !asIs) {
    const fix = correctTypo(typed)
    if (fix) {
      const again = await readAgenda(withParam(asSearch(params), 'q', fix.q), opts)
      if (again.total || again.ongoingTotal) return { ...again, understood: { ...again.understood, corrected: fix } }
    }
  }
  const state = agendaState(params, u)
  const [closest, ...counts] = await Promise.all([
    u.text && !asIs ? safe(closestArtist(u.text), null, 'closest artist') : null,
    ...relaxations(u, state, typed).map(async ({ label, params: next, change }) => {
      // Le nombre annoncé est celui de la page ouverte : mêmes filtres, cinéma à part compris.
      const page = await safeQueryEvents({ ...listQuery(agendaQuery(withoutCinema(next))), limit: 1 })
      return { label, params: next.toString(), change, n: 'error' in page && page.error ? 0 : (page.total ?? 0) }
    }),
  ])
  return { ...body, empty: { title: emptyTitle(u, state, typed), alternatives: counts.filter((c) => c.n > 0), closest } }
}

function asSearch(params: Params): URLSearchParams {
  if (params instanceof URLSearchParams) return params
  const s = new URLSearchParams()
  for (const k of Object.keys(params)) {
    const v = param(params, k)
    if (v != null) s.set(k, v)
  }
  return s
}

/** Sans ce qui ne change pas la liste (sinon la même liste serait gardée plusieurs fois). */
function listQuery(q: EventQuery): EventQuery {
  const { ignored: _ignored, weekByDefault: _week, station: _station, ...rest } = q
  return rest
}

/** Les expos et saisons déjà en cours pendant la période, montrées à part. */
const ongoingQuery = (query: EventQuery): EventQuery => ({ ...query, excludeOngoing: false, ongoingOnly: true, runsOnly: true, cursor: null, sort: 'ending', limit: 10 })

/**
 * Le nombre de sorties d'une période, tel que l'Agenda et « Ce soir » l'écrivent (ACC-002) : la même
 * requête, donc la même réponse gardée en mémoire. Cinéma à part, expos et saisons comptées en plus.
 */
export async function windowTotals(when: string): Promise<{ count: number; ongoing: number }> {
  const query = listQuery(agendaQuery(withoutCinema(new URLSearchParams({ when }))))
  const [list, ongoing] = await Promise.all([safeQueryEvents({ ...query, limit: AGENDA_PAGE, offset: 0 }), when === 'night' ? null : safeQueryEvents(ongoingQuery(query))])
  if ('error' in list && list.error) throw new Error('window totals failed')
  return { count: list.total ?? 0, ongoing: ongoing && !ongoing.error ? (ongoing.total ?? 0) : 0 }
}

async function readAgenda(params: Params, opts: AgendaOptions): Promise<AgendaResponse> {
  const now = new Date()
  const read = agendaQuery(params, now)
  const query = listQuery(read)
  const affiche = isAfficheMode(params)
  const limit = Math.min(Math.max(opts.limit ?? AGENDA_PAGE, 1), 48)
  const byOffset = query.sort !== 'soon'
  const offset = byOffset ? Math.min(Math.max(opts.offset ?? 0, 0), 2000) : 0
  const firstPage = !query.cursor && offset === 0
  const window = resolveWindow(query.when, now)
  const text = query.q?.trim() || null

  const [page, ongoing, months, days, artists, venues] = await Promise.all([
    safeQueryEvents({ ...query, limit, offset }),
    // Une expo en cours n'a pas d'heure de début ce soir-là : rien à montrer « après 22 h ».
    firstPage && !affiche && !query.hour && window?.key !== 'night'
      ? safeQueryEvents(ongoingQuery(query))
      : null,
    firstPage ? safe(getMonthCounts(query), [], 'months') : null,
    firstPage && window?.key === 'calendar-month' && query.when ? safe(getDayCounts(query, query.when), [], 'days') : null,
    firstPage && text && text.length >= 2 ? safe(suggestArtists(text), [], 'artists') : null,
    firstPage && text && text.length >= 3 ? safe(getSuggestions(text).then((s) => s.venues), [], 'venues') : null,
  ])

  // A failed query must not look like "nothing on" (nor be cached as such).
  if ('error' in page && page.error) throw new Error('agenda listing failed')

  const body: AgendaResponse = {
    understood: understand(read, window?.label ?? null, text),
    // La distance d'une carte se lit « de moi » : on ne l'écrit pas quand elle part d'une station.
    events: read.station ? page.events.map((e) => ({ ...e, distanceKm: null })) : page.events,
    nextCursor: page.nextCursor ?? null,
    nextOffset: byOffset && page.hasMore ? offset + page.events.length : null,
  }
  if (firstPage) {
    body.total = page.total
    if (ongoing && !ongoing.error) {
      body.ongoing = ongoing.events
      body.ongoingTotal = ongoing.total
    }
    if (months) body.months = months.map((m) => ({ ...m, label: formatMonthChip(m.key, now) }))
    if (days) body.days = days
    if (artists) body.artists = artists.slice(0, 4)
    if (venues) body.venues = venues.slice(0, 3)
  }
  return body
}
