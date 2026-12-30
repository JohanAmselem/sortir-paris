/**
 * Central event data layer. Every page and API route goes through here so the
 * definition of "live", of a time window, of a filter or of the ranking exists
 * exactly once.
 */
import 'server-only'
import { unstable_cache } from 'next/cache'
import { events, venues, categories, withStatementTimeout } from '@sortir/db'
import { and, asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { DEFAULT_DURATION_MS, LONG_RUN_MS, isLongRun, resolveWindow, type TimeWindow } from '@/lib/paris-time'
import { INTENT_RULES, NOT_ONE_EVENING_REGEX, OUTING_CATEGORIES, RECURRING_CLASS_CATEGORIES, TOPIC_RULES } from './taxonomy'
import { ACCENTS_FROM, ACCENTS_TO, filmSlug, foldText } from './fold'
import { workLikePattern } from './works-utils'
import { SIGNATURE_VENUE_REGEX, isSignatureVenue } from '@/lib/venues-signature'
import { cardPrice } from '@/lib/format'
import { hdImageUrl } from '@/lib/images'
import type { MapRows } from '@/lib/map-list'
import { plainText } from '@/lib/plain-text'
import { GENRE_BY_SLUG, MUSIC_CATEGORIES } from '@/lib/tastes'
import { searchTokens, tokenMatch } from '@/lib/search/tokens'
import { LINK_DEAD_AFTER, TICKET_MAX_AGE_DAYS, freshTicket, type TicketState } from './ticket'

export { foldText }
import type { CardEvent, EventPage, EventQuery } from './types'

/**
 * "Now" rounded to 5 minutes, for display and windows. It is NOT part of any cache
 * key: keys used to include it, so every cached listing expired at the same instant
 * every 5 minutes and all pages hit the database together (outage of 9 Oct 2026).
 */
const BUCKET_MS = 5 * 60 * 1000
export const bucketNow = () => new Date(Math.floor(Date.now() / BUCKET_MS) * BUCKET_MS)

const DEFAULT_DURATION = sql.raw(`interval '${DEFAULT_DURATION_MS / 60000} minutes'`)
const LONG_RUN = sql.raw(`interval '${LONG_RUN_MS / 60000} minutes'`)

/** Dates in raw SQL fragments must be sent as ISO strings (postgres.js does not map them). */
export const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`

/** Effective end of an event (end_date, or start + 2h). */
export const effectiveEndSql = sql`coalesce(${events.endDate}, ${events.startDate} + ${DEFAULT_DURATION})`
const isLongRunSql = sql`(${events.endDate} is not null and ${events.endDate} - ${events.startDate} > ${LONG_RUN})`

/**
 * Vraies séances (sql/0018, CAT-002). `sessions` : toutes les dates connues, ou la prochaine seulement.
 * La date d'une carte est la première séance à partir de `ref`, sinon le début de la période.
 */
const sessionLength = sql`make_interval(mins => coalesce(${events.sessionMinutes}, ${sql.raw(String(DEFAULT_DURATION_MS / 60000))}))`
export const startSql = (ref: Date) =>
  sql<Date>`coalesce((select min(s.at) from unnest(${events.sessions}) as s(at) where s.at + ${sessionLength} > ${ts(ref)}), ${events.startDate})`.mapWith(events.startDate)
/** Les séances gardées ont toutes une heure sûre, même quand la fiche affichée n'en a pas. */
const timeKnownSql = sql<boolean>`(${events.timeKnown} or ${events.sessions} is not null)`

/** Une exposition, ou une période sans heure connue : « à l'affiche », jamais comptée à un jour. */
export const undatedRunSql = sql`(${isLongRunSql} and (coalesce(${categories.slug}, '') = 'expos' or not ${timeKnownSql}))`

/** Pièces, humour et expositions : une période sans ses jours ne dit rien de « ce soir ». */
export const RUN_CATEGORIES = ['theatre', 'spectacles', 'expos']
const EVENING_KEYS = new Set(['now', 'next3h', 'tonight', 'night', 'evening'])
const ONE_DAY_MS = 36 * 3600_000
/** Ce qu'on peut proposer pour un soir : ni cours, ni pass, ni bon cadeau, ni repas (CAT-003). */
const PICKABLE_NATURES = ['sortie', 'lieu']

/** Published, not a duplicate, not over. */
export function liveCondition(now: Date): SQL {
  return and(
    eq(events.status, 'active'),
    sql`${events.canonicalEventId} is null`,
    sql`${effectiveEndSql} >= ${ts(now)}`
  )!
}

/** Ni complet, ni lien de billetterie mort. */
const ticketsLeft = (now: Date): SQL =>
  sql`(not (${events.ticketShown} = 'sold_out' and coalesce(${events.ticketShownAt}, '-infinity') > ${ts(new Date(now.getTime() - TICKET_MAX_AGE_DAYS * 86400_000))}) and ${events.linkFailures} < ${LINK_DEAD_AFTER})`

/** Une vraie sortie, encore à venir et qu'on peut réserver : ce qu'on propose dans un e-mail. */
export const proposable = (now: Date): SQL => and(liveCondition(now), sql`${events.nature} in ${PICKABLE_NATURES}`, ticketsLeft(now))!

/**
 * An event belongs to a window when it starts inside it, or when it already
 * started and is still running: long runs (exhibitions) for windows that accept
 * them, one-off events only if the window starts now (they are happening now).
 */
export function windowCondition(w: TimeWindow, now: Date): SQL {
  const startsNow = w.start.getTime() <= now.getTime() + 5 * 60_000
  const inWindow = sql`exists (select 1 from unnest(${events.sessions}) as s(at) where s.at <= ${ts(w.end)}
    and s.at + ${sessionLength} > ${ts(w.start)} ${startsNow || w.includeOngoing ? sql`` : sql`and s.at >= ${ts(w.start)}`})`
  const byPeriod = sql`(${effectiveEndSql} >= ${ts(w.start)} and (${events.startDate} >= ${ts(w.start)}
      ${w.includeOngoing ? sql`or ${isLongRunSql}` : sql``}
      ${startsNow ? sql`or not ${isLongRunSql}` : sql``}))`
  return and(
    // `start_date` est la première date à venir de la fiche : aucune séance ne vient avant elle.
    sql`${events.startDate} <= ${ts(w.end)}`,
    // Prochaine séance après le créneau : rien ne se joue avant. Avant le créneau : on ne sait pas.
    sql`case ${events.daysKnown} when 'all' then ${inWindow} when 'next' then (${inWindow} or (${byPeriod} and ${events.sessions}[1] < ${ts(w.start)})) else ${byPeriod} end`
  )!
}

/** Lowercase + strip French accents, same transform on both sides (constants in ./fold). */
// Inlined constants (not bind parameters) so the expression matches the trigram
// index idx_events_search_trgm (packages/db/sql/0006) character for character.
const foldSql = (expr: SQL) => sql`translate(lower(${expr}), ${sql.raw(`'${ACCENTS_FROM}'`)}, ${sql.raw(`'${ACCENTS_TO}'`)})`

/** Event text, indexed (GIN trigram) — keep in sync with 0006_search_index.sql. */
const eventSearchText = foldSql(
  sql`${events.title} || ' ' || coalesce(${events.shortDesc}, '') || ' ' || coalesce(${events.keywords}, '')`
)

/** « vers 20 h » : une demi-heure avant ou après. */
const AROUND_MINUTES = 30

/** Text match on the event or on its venue name (venues is small). `= any(array(…))`
 * lets Postgres combine both indexes (BitmapOr): 4.2 s → 0.17 s for "jazz". */
export function textMatch(op: 'like' | '~', pattern: string): SQL {
  return sql`(${eventSearchText} ${sql.raw(op)} ${pattern}
    or ${events.venueId} = any(array(select v.id from venues v where ${foldSql(sql`v.name`)} ${sql.raw(op)} ${pattern})))`
}

export function intentCondition(slug: string): SQL | null {
  const rule = INTENT_RULES[slug]
  if (!rule) return null
  const text = textMatch('~', foldText(rule.pattern))
  const parts: SQL[] = [
    rule.cinemaPattern
      ? sql`(${text} and (coalesce(${categories.slug}, '') <> 'cinema' or ${textMatch('~', foldText(rule.cinemaPattern))}))`
      : text,
  ]
  if (rule.categories?.length) {
    parts.push(sql`${categories.slug} in ${rule.categories}`)
  }
  const match = sql`(${sql.join(parts, sql` or `)})`
  if (!rule.excludePattern) return match
  return sql`(${match} and not ${textMatch('~', foldText(rule.excludePattern))})`
}

function distanceSql(lat: number, lng: number): SQL {
  return sql`(111.32 * sqrt(power(${venues.lat} - ${lat}, 2) + power((${venues.lng} - ${lng}) * cos(radians(${lat})), 2)))`
}

/** Titre affiché dans une liste (CAT-007). */
export const listTitleSql = sql<string>`coalesce(${events.shortTitle}, ${events.title})`

/**
 * Film key of a séance (same as filmSlug() in ./fold): one card per film.
 * Only evaluated on cinema rows.
 */
export const filmKeySql = sql`trim(both '-' from regexp_replace(${foldSql(sql`${events.title}`)}, '[^a-z0-9]+', '-', 'g'))`

/**
 * Rows of a work (same title key, see lib/events/works-utils.ts). The LIKE on
 * the indexed event text narrows the candidates with idx_events_search_trgm;
 * the exact key check runs on those few rows only.
 */
export function workMatchSql(slug: string): SQL {
  return sql`(${eventSearchText} like ${workLikePattern(slug)} and ${filmKeySql} = ${slug})`
}

/**
 * Ids of the "lieux phares" venues (lib/venues-signature.ts, matched on the
 * folded name, aliases included). One regex pass over the venues table every
 * 6 hours instead of one per listing query; the listings then use a plain
 * `venue_id in (…)` list. Empty on error: no boost, no "grandes scènes".
 */
const loadSignatureVenueIds = unstable_cache(
  async (): Promise<string[]> => {
    const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
      tx
        .select({ id: venues.id })
        .from(venues)
        .where(sql`${foldSql(sql`${venues.name}`)} ~ ${SIGNATURE_VENUE_REGEX}`)
        .limit(500)
    )
    return rows.map((r) => String(r.id))
  },
  ['signature-venue-ids-v1'],
  { revalidate: 6 * 3600, tags: ['venues'] }
)

// Next ignore un unstable_cache appelé depuis un autre (runQuery) : la recherche repartait à
// chaque liste (3 millions de fois). Gardée aussi en mémoire de la fonction, partagée entre requêtes.
const SIGNATURE_MEMORY_MS = 3600_000
let signatureMemory: { at: number; ids: Promise<string[]> } | null = null

export async function getSignatureVenueIds(): Promise<string[]> {
  if (!signatureMemory || Date.now() - signatureMemory.at > SIGNATURE_MEMORY_MS) {
    signatureMemory = { at: Date.now(), ids: loadSignatureVenueIds() }
  }
  const current = signatureMemory
  try {
    return await withTimeout(current.ids, STATEMENT_TIMEOUT_MS + 1500, 'signatureVenueIds')
  } catch (err) {
    // Un échec ne reste pas en mémoire.
    if (signatureMemory === current) signatureMemory = null
    console.error('[events] signature venues failed', err)
    return []
  }
}

export function signatureVenueSql(ids: string[]): SQL {
  return ids.length ? sql`${events.venueId} in ${ids}` : sql`false`
}

/** Venue in Paris proper (arrondissement known or 75xxx zip). */
const inParisSql = sql`(${venues.arrondissement} is not null or ${venues.zipCode} like '75%')`

/**
 * Editorial-ish ranking: quality, popularity, has picture, known time, soonness.
 * Paris first (petite couronne a bit lower), real outings before administrative
 * or professional sessions (mairie, permanence, job dating…).
 */
function relevanceSql(now: Date, start: SQL, signatureIds: string[]): SQL {
  return sql`(
    ${events.qualityScore}
    + case when ${venues.id} is null then -4 when ${inParisSql} then 0 else -10 end
    ${signatureIds.length ? sql`+ case when ${signatureVenueSql(signatureIds)} then 6 else 0 end` : sql``}
    + case when ${categories.slug} in ${OUTING_CATEGORIES} then 4 when ${categories.slug} is null then -4 else 0 end
    + least(${events.saveCount} * 3 + ${events.viewCount} / 25, 25)
    + case when ${events.imageUrl} is null then -25 else 0 end
    + case when ${timeKnownSql} then 0 else -8 end
    + case when ${events.priceStatus} = 'unknown' then -4 else 0 end
    + case when ${isLongRunSql} then -6 else 0 end
    - least(greatest(extract(epoch from (${start} - ${ts(now)})) / 86400, 0), 30) * 0.8
  )`
}

export const cardColumns = {
  id: events.id,
  slug: events.slug,
  title: events.title,
  shortTitle: events.shortTitle,
  shortDesc: events.shortDesc,
  imageUrl: events.imageUrl,
  startDate: events.startDate,
  endDate: events.endDate,
  timeKnown: events.timeKnown,
  priceMin: events.priceMin,
  priceMax: events.priceMax,
  priceStatus: events.priceStatus,
  isFree: events.isFree,
  priceFrom: events.priceFrom,
  priceGroup: events.priceGroup,
  priceCondition: events.priceCondition,
  daysKnown: events.daysKnown,
  sessionMinutes: events.sessionMinutes,
  ticketShown: events.ticketShown,
  ticketShownAt: events.ticketShownAt,
  saveCount: events.saveCount,
  qualityScore: events.qualityScore,
  categorySlug: categories.slug,
  categoryName: categories.name,
  categoryIcon: categories.icon,
  venueName: venues.name,
  venueSlug: venues.slug,
  venueArr: venues.arrondissement,
  venueCity: venues.city,
  venueZip: venues.zipCode,
  venueLat: venues.lat,
  venueLng: venues.lng,
}

type PriceTerms = 'shortTitle' | 'priceFrom' | 'priceGroup' | 'priceCondition' | 'daysKnown' | 'sessionMinutes'
type CardRow = {
  [K in Exclude<keyof typeof cardColumns, PriceTerms>]: unknown
} & { [K in PriceTerms]?: unknown } & { distanceKm?: unknown; filmN?: unknown; filmM?: unknown; filmTimes?: unknown; filmImage?: unknown; isNew?: unknown }

export function toCard(r: CardRow): CardEvent {
  const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d ? String(d) : null)
  return {
    id: String(r.id),
    slug: String(r.slug),
    // Listes et partage : le titre court s'il existe. La fiche garde le titre d'origine (CAT-007).
    title: String(r.shortTitle ?? r.title),
    shortDesc: plainText((r.shortDesc as string) ?? null),
    imageUrl: hdImageUrl((r.imageUrl as string) ?? (r.filmImage as string) ?? null),
    startDate: iso(r.startDate)!,
    endDate: iso(r.endDate),
    timeKnown: r.timeKnown !== false,
    priceMin: Number(r.priceMin ?? 0),
    priceMax: Number(r.priceMax ?? 0),
    priceStatus: (r.priceStatus as CardEvent['priceStatus']) ?? 'unknown',
    isFree: Boolean(r.isFree),
    ...(r.priceFrom === true ? { priceFrom: true } : {}),
    ...(r.priceGroup === true ? { priceGroup: true } : {}),
    ...(r.priceCondition ? { priceCondition: r.priceCondition as CardEvent['priceCondition'] } : {}),
    ...(r.daysKnown === 'all' || r.daysKnown === 'next' ? { session: { minutes: r.sessionMinutes == null ? null : Number(r.sessionMinutes) } } : {}),
    saveCount: Number(r.saveCount ?? 0),
    qualityScore: Number(r.qualityScore ?? 0),
    category: r.categorySlug
      ? { slug: String(r.categorySlug), name: String(r.categoryName), icon: (r.categoryIcon as string) ?? null }
      : null,
    venue: r.venueName
      ? {
          name: String(r.venueName),
          slug: String(r.venueSlug),
          arrondissement: (r.venueArr as string) ?? null,
          // Only kept outside Paris, where the town is what people need.
          city: !r.venueArr && !String(r.venueZip ?? '').startsWith('75') && r.venueCity ? String(r.venueCity) : null,
          lat: r.venueLat == null ? null : Number(r.venueLat),
          lng: r.venueLng == null ? null : Number(r.venueLng),
          signature: isSignatureVenue(String(r.venueName)),
        }
      : null,
    distanceKm: r.distanceKm == null ? null : Math.round(Number(r.distanceKm) * 10) / 10,
    ...(r.isNew === true ? { isNew: true } : {}),
    // Un film garde ses autres séances : seule une sortie simple peut être « complète ».
    ...(!(Number(r.filmN ?? 0) > 1) && freshTicket({ state: (r.ticketShown as TicketState) ?? 'unknown', seenAt: iso(r.ticketShownAt), source: null }, null, bucketNow()) === 'sold_out' ? { soldOut: true } : {}),
    film:
      r.filmN != null && Number(r.filmN) > 1
        ? {
            slug: filmSlug(String(r.title)),
            seances: Number(r.filmN),
            salles: Number(r.filmM ?? 1),
            nextTimes: toIsoList(r.filmTimes).slice(0, 4),
          }
        : null,
  }
}

/** Postgres arrays come back as JS arrays or as '{…}' literals depending on the driver path. */
function toIsoList(v: unknown): string[] {
  const list = Array.isArray(v)
    ? v
    : typeof v === 'string'
      ? v.replace(/^\{|\}$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')).filter(Boolean)
      : []
  return list.map((x) => (x instanceof Date ? x : new Date(String(x)))).filter((d) => !Number.isNaN(d.getTime())).map((d) => d.toISOString())
}

export function buildConditions(
  query: EventQuery,
  now: Date,
  signatureIds: string[] = []
): { where: SQL; window: TimeWindow | null } {
  // Cancellations and administrative topics are scored at ingestion (scrapers/validation):
  // computing them here on every row made each listing ~10x heavier (outage of 9 Oct, 14:00).
  const conds: SQL[] = [liveCondition(now)]
  const window = resolveWindow(query.when, now)
  if (window) conds.push(windowCondition(window, now))
  const start = startSql(window?.start ?? now)
  if (window && !query.ongoingOnly && window.end.getTime() - window.start.getTime() <= ONE_DAY_MS) {
    // Jours inconnus : la fiche reste « à l'affiche », on n'affirme pas qu'elle joue ce jour-là.
    // Une expo sans ses jours reste proposée en journée, pas le soir.
    const cats = EVENING_KEYS.has(window.key) ? RUN_CATEGORIES : RUN_CATEGORIES.filter((c) => c !== 'expos')
    conds.push(sql`not (${isLongRunSql} and ${events.daysKnown} <> 'all' and ${start} < ${ts(window.start)} and coalesce(${categories.slug}, '') in ${cats})`)
  }

  if (query.categories?.length) conds.push(inArray(categories.slug, query.categories))
  if (query.excludeCategories?.length) {
    conds.push(sql`(${categories.slug} is null or ${categories.slug} not in ${query.excludeCategories})`)
  }
  const genres = (query.genres ?? []).filter((g) => g in GENRE_BY_SLUG)
  if (genres.length) {
    const pattern = genres.map((g) => GENRE_BY_SLUG[g].pattern).join('|')
    conds.push(sql`(coalesce(${categories.slug}, '') not in ${MUSIC_CATEGORIES} or ${textMatch('~', pattern)})`)
  }
  if (query.seenWithinDays) conds.push(sql`${events.lastSeenAt} >= ${ts(new Date(now.getTime() - query.seenWithinDays * 86400_000))}`)
  if (query.createdAfter) conds.push(sql`${events.createdAt} > ${ts(new Date(query.createdAfter))}`)
  if (query.excludeTitle) conds.push(sql`lower(${events.title}) <> ${query.excludeTitle.toLowerCase()}`)
  const evening = window ? ['tonight', 'next3h', 'night', 'evening'].includes(window.key) : false
  // « Encore ouvert » : une fin donnée par la source, ou pas encore commencé. Jamais une durée supposée.
  if (window?.key === 'night') conds.push(sql`(${start} >= ${ts(now)} or ${events.endDate} is not null or ${events.sessionMinutes} is not null)`)
  // Qui cherche « bon cadeau » ou « cours de salsa » le trouve toujours.
  if (query.bookable || (evening && !query.q)) conds.push(sql`${events.nature} in ${PICKABLE_NATURES}`)
  if (evening) {
    // Weekly classes stored as one long run (yoga, conversation, atelier hebdo) start
    // "tonight" every week, and a pass or a course is not one evening out: they stay in
    // their category, not in "Ce soir".
    conds.push(sql`not (${events.endDate} is not null and ${events.endDate} - ${events.startDate} > interval '60 days'
      and (${categories.slug} is null or ${categories.slug} in ${RECURRING_CLASS_CATEGORIES}))`)
    conds.push(sql`not (${isLongRunSql} and lower(${events.title}) ~ ${NOT_ONE_EVENING_REGEX})`)
  }
  if (query.arrondissements?.length) conds.push(inArray(venues.arrondissement, query.arrondissements))
  if (query.free) conds.push(eq(events.priceStatus, 'free'))
  if (query.maxPrice != null && query.maxPrice >= 0) {
    // Sans prix minimum, la fiche affiche le maximum : c'est lui qui compte.
    conds.push(sql`(${events.priceStatus} = 'free' or (${events.priceStatus} = 'paid' and (case when ${events.priceMin} > 0 then ${events.priceMin} else ${events.priceMax} end) <= ${Math.round(query.maxPrice * 100)}))`)
  }
  if (query.runsEndingWithinDays) {
    conds.push(isLongRunSql)
    conds.push(sql`${events.endDate} <= ${ts(new Date(now.getTime() + query.runsEndingWithinDays * 86400_000))}`)
  }
  if (query.oneOffOnly) conds.push(sql`not ${isLongRunSql}`)
  if (query.sureSession) conds.push(sql`(not ${isLongRunSql} or ${events.daysKnown} <> 'unknown')`)
  if (query.runsOnly) conds.push(isLongRunSql)
  if (query.notStarted) conds.push(sql`${start} > ${ts(now)}`)
  if (query.bookable) conds.push(ticketsLeft(now))
  if (query.hour) {
    // Une soirée va de 5 h à 5 h : « après 22 h » compte aussi un DJ à 0 h 30. Sans heure connue, on ne promet rien.
    const night = (m: number) => (m + 1440 - 300) % 1440
    const at = night(query.hour.minutes)
    const local = sql`(${start} at time zone 'Europe/Paris')`
    const minute = sql`((extract(hour from ${local})::int * 60 + extract(minute from ${local})::int + 1140) % 1440)`
    conds.push(timeKnownSql)
    if (query.hour.kind === 'after') conds.push(sql`${minute} >= ${at}`)
    else if (query.hour.kind === 'before') conds.push(sql`${minute} < ${at}`)
    else conds.push(sql`${minute} between ${at - AROUND_MINUTES} and ${at + AROUND_MINUTES}`)
  }
  const startRef = window?.start ?? now
  // Les agendas ouverts redatent une exposition au jour même : elle est « en cours », pas une
  // sortie du jour. Pareil sans horaire connu. Une pièce avec une heure reste au jour de sa prochaine séance.
  const ongoingSql = sql`(${start} < ${ts(startRef)} or (${isLongRunSql} and ((${events.sessions} is null and ${start} < ${ts(new Date(startRef.getTime() + 3600_000))}) or ${undatedRunSql})
    and (${start} at time zone 'Europe/Paris')::date <= (${ts(startRef)} at time zone 'Europe/Paris')::date))`
  if (query.excludeOngoing) conds.push(sql`not ${ongoingSql}`)
  if (query.ongoingOnly) conds.push(ongoingSql)
  if (query.zone === 'paris') conds.push(inParisSql)
  if (query.zone === 'banlieue') conds.push(sql`(${venues.id} is not null and not ${inParisSql})`)
  if (query.withImage) conds.push(sql`${events.imageUrl} is not null`)
  if (query.venueSlug) conds.push(eq(venues.slug, query.venueSlug))
  if (query.signatureOnly) conds.push(signatureVenueSql(signatureIds))
  if (query.ids) conds.push(query.ids.length ? sql`${events.id} in ${query.ids}` : sql`false`)
  if (query.excludeIds?.length) conds.push(sql`${events.id} not in ${query.excludeIds}`)
  for (const slug of query.intents ?? []) {
    const c = intentCondition(slug)
    if (c) conds.push(c)
  }
  for (const slug of query.topics ?? []) {
    const rule = TOPIC_RULES[slug]
    if (!rule) continue
    const match = textMatch('~', foldText(rule.pattern))
    conds.push(rule.excludePattern ? sql`(${match} and not ${textMatch('~', foldText(rule.excludePattern))})` : match)
  }
  if (query.q) {
    for (const t of searchTokens(query.q)) {
      const { op, pattern } = tokenMatch(t)
      conds.push(textMatch(op, pattern))
    }
  }
  if (query.near) {
    const radius = query.near.radiusKm ?? 3
    conds.push(sql`${venues.lat} is not null`)
    // Cheap bounding box first (uses idx_venues_geo), exact distance after.
    const dLat = radius / 111.32
    const dLng = radius / (111.32 * Math.cos((query.near.lat * Math.PI) / 180))
    conds.push(sql`${venues.lat} between ${query.near.lat - dLat} and ${query.near.lat + dLat}`)
    conds.push(sql`${venues.lng} between ${query.near.lng - dLng} and ${query.near.lng + dLng}`)
    conds.push(sql`${distanceSql(query.near.lat, query.near.lng)} <= ${radius}`)
  }
  return { where: and(...conds)!, window }
}

/** Server-side limit for listing queries (Postgres cancels them itself). */
export const STATEMENT_TIMEOUT_MS = 6000

const NEW_EVENT_MS = 7 * 86400_000

/**
 * Keyset cursor for sort 'soon': "<0|1>.<start ISO>.<id>" (0 = starts in the
 * window, 1 = already running). Unlike offsets it has no page limit: the agenda
 * scrolls to 2028.
 */
export function encodeCursor(row: { startDate: string; id: string }, windowStart: Date): string {
  const ongoing = new Date(row.startDate) < windowStart ? 1 : 0
  return `${ongoing}.${row.startDate}.${row.id}`
}

export function decodeCursor(cursor: string | null | undefined): { ongoing: 0 | 1; start: Date; id: string } | null {
  if (!cursor) return null
  const m = /^([01])\.(\d{4}-\d{2}-\d{2}T[\d:.]+Z)\.([0-9a-f-]{36})$/i.exec(cursor)
  if (!m) return null
  const start = new Date(m[2])
  if (Number.isNaN(start.getTime())) return null
  return { ongoing: m[1] === '1' ? 1 : 0, start, id: m[3].toLowerCase() }
}

async function runQuery(query: EventQuery): Promise<EventPage> {
  const nowMs = bucketNow().getTime()
  const now = new Date(nowMs)
  const limit = Math.min(Math.max(query.limit ?? 24, 1), 100)
  const offset = Math.max(query.offset ?? 0, 0)
  const sort = query.sort ?? (query.near ? 'distance' : 'relevance')
  const signatureIds = query.signatureOnly || sort === 'relevance' ? await getSignatureVenueIds() : []
  const { where, window } = buildConditions(query, now, signatureIds)

  const order: SQL[] = []
  const windowStart = window?.start ?? now
  const start = startSql(windowStart)
  const ongoingFlag = sql`(case when ${start} < ${ts(windowStart)} then 1 else 0 end)`
  const cursor = sort === 'soon' ? decodeCursor(query.cursor) : null
  switch (sort) {
    case 'soon':
      // Ongoing runs after the one-offs starting soon.
      order.push(asc(ongoingFlag), asc(start))
      break
    case 'popular':
      order.push(desc(sql`${events.saveCount} * 3 + ${events.viewCount}`))
      break
    case 'ending':
      order.push(asc(effectiveEndSql))
      break
    case 'distance':
      // Same venue (same distance): soonest first.
      if (query.near) order.push(asc(distanceSql(query.near.lat, query.near.lng)), asc(start))
      break
    case 'random':
      order.push(sql`md5(${events.id}::text || ${Math.floor(nowMs / 3600_000)})`)
      break
    default:
      order.push(desc(relevanceSql(now, start, signatureIds)))
  }
  order.push(asc(events.id))

  const groupFilms = shouldGroupFilms(query)

  return withStatementTimeout(STATEMENT_TIMEOUT_MS, async (tx) => {
    // One row per film among the cinema séances matching the same filters: the
    // next séance stands for the film, with counts and the next times. Computed
    // on the cinema rows only (one GROUP BY), joined back on the chosen séance.
    const films = groupFilms
      ? tx
          .select({
            best: sql<string>`(array_agg(${events.id} order by ${events.startDate}, ${events.id}))[1]`.as('film_best'),
            n: sql<number>`count(*)`.as('film_n'),
            m: sql<number>`count(distinct ${events.venueId})`.as('film_m'),
            times: sql<string[]>`(array_agg(${events.startDate} order by ${events.startDate}))[1:4]`.as('film_times'),
            image: sql<string | null>`(array_agg(${events.imageUrl} order by ${events.startDate}) filter (where ${events.imageUrl} is not null))[1]`.as('film_image'),
          })
          .from(events)
          .leftJoin(venues, eq(events.venueId, venues.id))
          .leftJoin(categories, eq(events.categoryId, categories.id))
          .where(and(where, eq(categories.slug, 'cinema')))
          .groupBy(filmKeySql)
          .as('films')
      : null

    const filmWhere0 = films ? and(where, sql`(${categories.slug} is distinct from 'cinema' or ${films.best} is not null)`)! : where
    // The cursor only narrows the outer rows: a film keeps its first séance as its place.
    const filmWhere = cursor
      ? and(filmWhere0, sql`(${ongoingFlag}, ${start}, ${events.id}) > (${cursor.ongoing}, ${ts(cursor.start)}, ${cursor.id}::uuid)`)!
      : filmWhere0
    const base = tx
      .select({
        ...cardColumns,
        startDate: start,
        timeKnown: timeKnownSql,
        distanceKm: query.near ? distanceSql(query.near.lat, query.near.lng) : sql`null`,
        filmN: films ? films.n : sql`null`,
        filmM: films ? films.m : sql`null`,
        filmTimes: films ? films.times : sql`null`,
        filmImage: films ? films.image : sql`null`,
        // Cinema séances are created every day: never a "new date".
        isNew: sql<boolean>`(${events.createdAt} > ${ts(new Date(nowMs - NEW_EVENT_MS))} and ${categories.slug} is distinct from 'cinema')`,
      })
      .from(events)
      .leftJoin(venues, eq(events.venueId, venues.id))
      .leftJoin(categories, eq(events.categoryId, categories.id))
    // limit + 1 tells whether there is more without counting everything.
    const rows = await (films ? base.leftJoin(films, sql`${films.best} = ${events.id}`) : base)
      .where(filmWhere)
      .orderBy(...order)
      .limit(limit + 1)
      .offset(offset)

    const hasMore = rows.length > limit
    const page = rows.slice(0, limit)
    let total = offset + page.length + (hasMore ? 1 : 0)
    // The exact total is only shown with the first page ("1 234 sorties").
    // Films count once each, like the cards.
    if (offset === 0 && !cursor && hasMore) {
      const [c] = await tx
        .select({
          n: groupFilms
            ? sql<number>`count(*) filter (where ${categories.slug} is distinct from 'cinema') + count(distinct ${filmKeySql}) filter (where ${categories.slug} = 'cinema')`
            : sql<number>`count(*)`,
        })
        .from(events)
        .leftJoin(venues, eq(events.venueId, venues.id))
        .leftJoin(categories, eq(events.categoryId, categories.id))
        .where(where)
      total = Number(c?.n ?? total)
    }
    const cards = page.map(toCard)
    const last = cards.at(-1)
    const nextCursor = sort === 'soon' && hasMore && last ? encodeCursor(last, windowStart) : null
    return { events: cards, total, hasMore, nextCursor }
  })
}

/** Au-delà, la liste de la carte renvoie vers l'agenda : un téléphone ne télécharge pas un mois entier. */
const MAP_ROWS_MAX = 2500

/** Les sorties d'une période, une par ligne et triées par heure, pour la liste de la carte (/api/map/list). */
export async function loadMapRows(query: EventQuery): Promise<MapRows> {
  const now = bucketNow()
  const { where, window } = buildConditions(query, now)
  const windowStart = window?.start ?? now
  const start = startSql(windowStart)
  // Ni texte ni photo : la liste n'en montre pas.
  const { shortDesc: _shortDesc, imageUrl: _imageUrl, ...columns } = cardColumns
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS * 2, (tx) =>
    tx
      .select({ ...columns, startDate: start, timeKnown: timeKnownSql })
      .from(events)
      .innerJoin(venues, eq(events.venueId, venues.id))
      .leftJoin(categories, eq(events.categoryId, categories.id))
      .where(and(where, sql`${venues.lat} is not null`, sql`${venues.lng} is not null`))
      .orderBy(asc(sql`(case when ${start} < ${ts(windowStart)} then 1 else 0 end)`), asc(start), asc(events.id))
      .limit(MAP_ROWS_MAX + 1)
  )
  return {
    more: rows.length > MAP_ROWS_MAX,
    rows: rows.slice(0, MAP_ROWS_MAX).map((r) => {
      const e = toCard({ ...r, shortDesc: null, imageUrl: null })
      const price = cardPrice(e)
      const area = e.venue!.arrondissement ?? e.venue!.city
      // Une fin donnée par la source : celle de la séance, ou celle de la fiche quand elle tient en une soirée.
      const until = e.session?.minutes ? new Date(new Date(e.startDate).getTime() + e.session.minutes * 60_000).toISOString() : isLongRun(e) ? null : e.endDate
      return {
        slug: e.slug,
        title: e.title,
        start: e.startDate,
        ...(e.timeKnown ? { timeKnown: true } : {}),
        ...(e.timeKnown && until ? { until } : {}),
        price: e.soldOut ? 'Complet' : price.tone === 'unknown' ? 'Prix inconnu' : price.label,
        ...(e.soldOut || price.tone === 'unknown' ? { tone: 'unknown' as const } : price.tone === 'free' ? { tone: 'free' as const } : {}),
        venue: e.venue!.name,
        ...(area ? { area } : {}),
        lat: e.venue!.lat!,
        lng: e.venue!.lng!,
      }
    }),
  }
}

/** Cinema séances are grouped per film unless the query targets precise events. */
export function shouldGroupFilms(query: EventQuery): boolean {
  if (query.groupFilms === false || query.ids) return false
  if (query.categories?.length && !query.categories.includes('cinema')) return false
  if (query.excludeCategories?.includes('cinema')) return false
  return true
}

/** Reject after `ms` so a stuck query can never hang a page render. */
export function withTimeout<T>(promise: Promise<T>, ms = 8000, label = 'query'): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    }),
  ])
}

type KeptList = { at: number; page: EventPage }

const LIST_TIMEOUT_MS = STATEMENT_TIMEOUT_MS + 1500
const running = new Map<string, { since: number; read: Promise<KeptList> }>()

/**
 * Une seule lecture de la base à la fois pour une même liste : celle du cache et celle du visiteur se
 * partagent. Une lecture restée sans réponse (fonction mise en veille) n'est plus attendue ensuite.
 */
function readList(q: EventQuery): Promise<KeptList> {
  const key = JSON.stringify(q)
  const current = running.get(key)
  if (current && Date.now() - current.since < LIST_TIMEOUT_MS) return current.read
  const read = runQuery(q)
    .then((page) => ({ at: Date.now(), page }))
    .finally(() => running.get(key)?.read === read && running.delete(key))
  running.set(key, { since: Date.now(), read })
  return read
}

// Keyed by the query only. After 15 min the kept list is still served, whatever its age, and refreshed
// for the next visitor (the catalogue changes twice a day; each refresh is a database query).
const cachedQuery = unstable_cache(readList, ['events-query-v14'], { revalidate: 900, tags: ['events'] })

/** Au-delà, on relit avant de montrer : le premier visiteur du matin voyait « Ce soir » de la veille (TEC-002). */
const LIST_TOO_OLD_MS = 3600_000

/** Cached, time-bucketed event query. Geolocated queries are rounded to ~100 m for cache hits. */
export async function queryEvents(query: EventQuery): Promise<EventPage> {
  const q: EventQuery = { ...query }
  if (q.near) {
    q.near = {
      lat: Math.round(q.near.lat * 1000) / 1000,
      lng: Math.round(q.near.lng * 1000) / 1000,
      radiusKm: q.near.radiusKm,
    }
  }
  if (q.q) q.q = q.q.trim().slice(0, 120)
  const kept = await withTimeout(cachedQuery(q), LIST_TIMEOUT_MS, 'queryEvents')
  if (Date.now() - kept.at < LIST_TOO_OLD_MS) return kept.page
  // Base muette : l'ancienne liste vaut mieux que rien.
  return withTimeout(readList(q), LIST_TIMEOUT_MS, 'queryEvents').then((fresh) => fresh.page, () => kept.page)
}

/**
 * Lecture directe, sans cache : la lettre part une fois, avec des listes du moment.
 */
export const queryEventsNow = (query: EventQuery): Promise<EventPage> => withTimeout(runQuery(query), STATEMENT_TIMEOUT_MS + 1500, 'queryEventsNow')

/** Same as queryEvents but never throws: returns an empty page and logs. */
export async function safeQueryEvents(query: EventQuery): Promise<EventPage & { error?: boolean }> {
  try {
    return await queryEvents(query)
  } catch (err) {
    console.error('[events] query failed', err)
    return { events: [], total: 0, hasMore: false, error: true }
  }
}

/**
 * Re-order so the same venue / category doesn't repeat back-to-back.
 * Keeps the overall ranking (greedy pick of the best remaining compatible item).
 */
export function diversify(list: CardEvent[], max: number): CardEvent[] {
  const out: CardEvent[] = []
  const pool = [...list]
  const venueCount = new Map<string, number>()
  while (out.length < max && pool.length) {
    const prevCat = out.at(-1)?.category?.slug
    let idx = pool.findIndex(
      (e) =>
        (venueCount.get(e.venue?.slug ?? e.id) ?? 0) === 0 &&
        (e.category?.slug !== prevCat || !prevCat)
    )
    if (idx === -1) idx = pool.findIndex((e) => (venueCount.get(e.venue?.slug ?? e.id) ?? 0) < 2)
    if (idx === -1) idx = 0
    const [picked] = pool.splice(idx, 1)
    out.push(picked)
    const key = picked.venue?.slug ?? picked.id
    venueCount.set(key, (venueCount.get(key) ?? 0) + 1)
  }
  return out
}

/** Counts per category for the live catalogue (navigation badges). */
export const getCategoryCounts = unstable_cache(
  async () => {
    const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
      tx
        .select({ slug: categories.slug, n: sql<number>`count(*)` })
        .from(events)
        .innerJoin(categories, eq(events.categoryId, categories.id))
        .where(liveCondition(bucketNow()))
        .groupBy(categories.slug)
    )
    return Object.fromEntries(rows.map((r) => [r.slug, Number(r.n)])) as Record<string, number>
  },
  ['category-counts-v2'],
  { revalidate: 1800, tags: ['events'] }
)
