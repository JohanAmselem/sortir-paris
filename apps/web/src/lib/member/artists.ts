/**
 * Artist alerts: member-side data access (server only). Every read goes
 * through withStatementTimeout, is LIMITed and uses idx_event_artists_key.
 */
import 'server-only'
import { comebackView, soleArtist, type Comeback } from '@/lib/events/comeback'
import { unstable_cache } from 'next/cache'
import { and, asc, eq, gte, inArray, isNull, sql } from 'drizzle-orm'
import { alertSettings, db, eventArtists, events, userFollows, venues, withStatementTimeout } from '@sortir/db'
import { STATEMENT_TIMEOUT_MS, listTitleSql, withTimeout } from '@/lib/events/query'
import { DEFAULT_ALERT_SETTINGS, type AlertSettingsValue } from '@/lib/alerts'
import { ARTIST_KEY_MAX, artistDisplayName, artistKey, isValidArtistKey } from '@/lib/artists'
import { MAX_FOLLOWS } from '@/lib/follows'

export const SUGGEST_LIMIT = 8

export interface ArtistSuggestion {
  key: string
  name: string
  /** Upcoming live events in Paris. */
  dates: number
}

/**
 * Artists currently playing whose key starts with the query, or has a word
 * starting with it. event_artists is small (a few rows per concert); results
 * are cached per normalized query.
 */
async function loadSuggestions(q: string): Promise<ArtistSuggestion[]> {
  const esc = q.replace(/[\\%_]/g, (c) => '\\' + c)
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({
        key: eventArtists.artistKey,
        name: sql<string>`min(${eventArtists.name})`,
        dates: sql<number>`count(*)::int`,
      })
      .from(eventArtists)
      .innerJoin(events, eq(events.id, eventArtists.eventId))
      .where(
        and(
          sql`(${eventArtists.artistKey} like ${esc + '%'} or ${eventArtists.artistKey} like ${'% ' + esc + '%'})`,
          eq(events.status, 'active'),
          isNull(events.canonicalEventId),
          gte(events.startDate, sql`now()`)
        )
      )
      .groupBy(eventArtists.artistKey)
      // Exact and prefix matches first, then the busiest artists.
      .orderBy(sql`(${eventArtists.artistKey} like ${esc + '%'}) desc`, sql`count(*) desc`, asc(eventArtists.artistKey))
      .limit(SUGGEST_LIMIT)
  )
  return rows.map((r) => ({ key: r.key, name: r.name, dates: Number(r.dates) }))
}

const cachedSuggestions = unstable_cache(loadSuggestions, ['artist-suggest-v1'], { revalidate: 1800, tags: ['events'] })

export async function suggestArtists(raw: string): Promise<ArtistSuggestion[]> {
  const q = artistKey(raw.slice(0, 120)).slice(0, ARTIST_KEY_MAX).trim()
  if (q.length < 2) return []
  return withTimeout(cachedSuggestions(q), STATEMENT_TIMEOUT_MS + 1500, 'artistSuggest')
}

/** Assez proche pour poser la question (« Tu cherches Ilyes Djadel ? »), jamais pour corriger d'office. */
const CLOSE_ENOUGH = 0.5

async function loadClosest(q: string): Promise<string | null> {
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({ name: sql<string>`min(${eventArtists.name})` })
      .from(eventArtists)
      .innerJoin(events, eq(events.id, eventArtists.eventId))
      .where(
        and(
          sql`similarity(${eventArtists.artistKey}, ${q}) >= ${CLOSE_ENOUGH}`,
          eq(events.status, 'active'),
          isNull(events.canonicalEventId),
          gte(events.startDate, sql`now()`)
        )
      )
      .groupBy(eventArtists.artistKey)
      .orderBy(sql`similarity(${eventArtists.artistKey}, ${q}) desc`, asc(eventArtists.artistKey))
      .limit(1)
  )
  return rows[0]?.name ?? null
}

const cachedClosest = unstable_cache(loadClosest, ['artist-closest-v1'], { revalidate: 1800, tags: ['events'] })

/** L'artiste à l'affiche dont le nom ressemble le plus à ce texte, ou null. */
export async function closestArtist(raw: string): Promise<string | null> {
  const q = artistKey(raw.slice(0, 120)).slice(0, ARTIST_KEY_MAX).trim()
  if (q.length < 5) return null
  return withTimeout(cachedClosest(q), STATEMENT_TIMEOUT_MS + 1500, 'closestArtist')
}

export interface ArtistDate {
  key: string
  slug: string
  title: string
  startDate: string
  timeKnown: boolean
  venueName: string | null
  /** L'artiste est donné par la source, pas déduit du titre. */
  fromSource?: boolean
}

const MAX_DATES_ROWS = 300
export const DATES_PER_ARTIST = 3

/** Next Paris dates of the followed artists (event_artists), at most 3 per artist. */
export async function getArtistDates(keys: string[]): Promise<Map<string, ArtistDate[]>> {
  const valid = [...new Set(keys.filter(isValidArtistKey))]
  const out = new Map<string, ArtistDate[]>()
  if (!valid.length) return out
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({
        key: eventArtists.artistKey,
        slug: events.slug,
        title: listTitleSql,
        startDate: events.startDate,
        timeKnown: events.timeKnown,
        venueName: venues.name,
      })
      .from(eventArtists)
      .innerJoin(events, eq(events.id, eventArtists.eventId))
      .leftJoin(venues, eq(venues.id, events.venueId))
      .where(
        and(inArray(eventArtists.artistKey, valid), eq(events.status, 'active'), isNull(events.canonicalEventId), gte(events.startDate, sql`now()`))
      )
      .orderBy(asc(events.startDate))
      .limit(MAX_DATES_ROWS)
  )
  for (const r of rows) {
    const list = out.get(r.key) ?? []
    if (list.length >= DATES_PER_ARTIST) continue
    list.push({
      key: r.key,
      slug: r.slug,
      title: r.title,
      startDate: r.startDate instanceof Date ? r.startDate.toISOString() : String(r.startDate),
      timeKnown: r.timeKnown,
      venueName: r.venueName,
    })
    out.set(r.key, list)
  }
  return out
}

export const ARTIST_PAGE_DATES = 10

/** Next Paris dates of one artist (« Alertes concerts » demo), at most 10. */
async function loadUpcomingArtistDates(key: string): Promise<ArtistDate[]> {
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({
        key: eventArtists.artistKey,
        slug: events.slug,
        title: listTitleSql,
        startDate: events.startDate,
        timeKnown: events.timeKnown,
        venueName: venues.name,
        origin: eventArtists.origin,
      })
      .from(eventArtists)
      .innerJoin(events, eq(events.id, eventArtists.eventId))
      .leftJoin(venues, eq(venues.id, events.venueId))
      .where(and(eq(eventArtists.artistKey, key), eq(events.status, 'active'), isNull(events.canonicalEventId), gte(events.startDate, sql`now()`)))
      .orderBy(asc(events.startDate))
      .limit(ARTIST_PAGE_DATES)
  )
  return rows.map((r) => ({
    key: r.key,
    slug: r.slug,
    title: r.title,
    startDate: r.startDate instanceof Date ? r.startDate.toISOString() : String(r.startDate),
    timeKnown: r.timeKnown,
    venueName: r.venueName,
    fromSource: r.origin === 'source',
  }))
}

const cachedUpcomingArtistDates = unstable_cache(loadUpcomingArtistDates, ['artist-dates-v2'], { revalidate: 1800, tags: ['events'] })

/** Empty for an invalid key; throws on database errors (the API answers with an empty list). */
export async function getUpcomingArtistDates(key: string): Promise<ArtistDate[]> {
  if (!isValidArtistKey(key)) return []
  return withTimeout(cachedUpcomingArtistDates(key), STATEMENT_TIMEOUT_MS + 1500, 'artistDates')
}

/** La prochaine date de l'artiste d'une fiche passée (FIC-009) ; `null` si l'artiste n'est pas identifié. */
export async function safeGetComeback(e: { title: string; startDate: string }, linked: Array<{ key: string }>, now: Date): Promise<Comeback | null> {
  const artist = soleArtist(e.title, linked)
  if (!artist) return null
  try {
    const next = (await getUpcomingArtistDates(artist.key)).find((d) => new Date(d.startDate) > now && (artist.linked || d.fromSource))
    return next ? comebackView(e.startDate, next, now) : null
  } catch (err) {
    console.error('[comeback]', err)
    return null
  }
}

/** Artists of one event (event pages), cached with the page data. */
async function loadEventArtists(eventId: string): Promise<Array<{ key: string; name: string }>> {
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({ key: eventArtists.artistKey, name: eventArtists.name, origin: eventArtists.origin })
      .from(eventArtists)
      .where(eq(eventArtists.eventId, eventId))
      .limit(12)
  )
  // Source-given artists first (headliner order is not stored: keep it stable).
  return rows
    .sort((a, b) => Number(b.origin === 'source') - Number(a.origin === 'source') || a.name.localeCompare(b.name, 'fr'))
    .map(({ key, name }) => ({ key, name }))
}

const cachedEventArtists = unstable_cache(loadEventArtists, ['event-artists-v1'], { revalidate: 3600, tags: ['events'] })

/** Never throws: the artists line is optional on the page. */
export async function safeGetEventArtists(eventId: string): Promise<Array<{ key: string; name: string }>> {
  try {
    return await withTimeout(cachedEventArtists(eventId), STATEMENT_TIMEOUT_MS + 1500, 'eventArtists')
  } catch (err) {
    console.error('[event artists]', err)
    return []
  }
}

/** The member's alert settings (defaults without a row). */
export async function getAlertSettings(userId: string): Promise<AlertSettingsValue> {
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({
        emailEnabled: alertSettings.emailEnabled,
        pushEnabled: alertSettings.pushEnabled,
        notifyNewDate: alertSettings.notifyNewDate,
        notifyOnSale: alertSettings.notifyOnSale,
        notifyReminder: alertSettings.notifyReminder,
        notifySearch: alertSettings.notifySearch,
        notifyEnding: alertSettings.notifyEnding,
      })
      .from(alertSettings)
      .where(eq(alertSettings.userId, userId))
      .limit(1)
  )
  return rows[0] ?? DEFAULT_ALERT_SETTINGS
}

/**
 * Follow several artists at once (Spotify import). Keeps MAX_FOLLOWS, skips
 * artists already followed; returns how many were added and how many did not fit.
 */
export async function followArtists(
  userId: string,
  artists: Array<{ name: string }>
): Promise<{ added: number; skipped: number; already: number }> {
  const wanted = new Map<string, string>()
  for (const a of artists) {
    const name = artistDisplayName(a.name)
    const key = artistKey(name)
    if (isValidArtistKey(key) && !wanted.has(key)) wanted.set(key, name.slice(0, 160))
  }
  if (!wanted.size) return { added: 0, skipped: 0, already: 0 }
  const existing = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({ kind: userFollows.kind, term: userFollows.term })
      .from(userFollows)
      .where(eq(userFollows.userId, userId))
      .limit(MAX_FOLLOWS + 50)
  )
  const terms = new Set(existing.filter((f) => f.kind === 'artist' && f.term).map((f) => f.term!))
  const fresh = [...wanted].filter(([key]) => !terms.has(key))
  const room = Math.max(0, MAX_FOLLOWS - existing.length)
  const toAdd = fresh.slice(0, room)
  let added = 0
  if (toAdd.length) {
    const rows = await db
      .insert(userFollows)
      .values(toAdd.map(([term, label]) => ({ userId, kind: 'artist' as const, venueId: null, term, label })))
      .onConflictDoNothing()
      .returning({ id: userFollows.id })
    added = rows.length
  }
  return { added, skipped: fresh.length - toAdd.length, already: wanted.size - fresh.length }
}
