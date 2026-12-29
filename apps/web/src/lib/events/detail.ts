import 'server-only'
import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import { events, venues, categories, withStatementTimeout } from '@sortir/db'
import { and, eq, sql } from 'drizzle-orm'
import { STATEMENT_TIMEOUT_MS, withTimeout } from './query'
import { plainText } from '@/lib/plain-text'
import type { PriceCondition } from '@/lib/format'
import type { DaysKnown } from './sessions'
import { LINK_DEAD_AFTER, type TicketInfo } from './ticket'

export interface EventDetail {
  id: string
  slug: string
  title: string
  /** Titre des listes et du partage, quand il diffère du titre d'origine (CAT-007). */
  shortTitle: string | null
  description: string | null
  shortDesc: string | null
  imageUrl: string | null
  startDate: string
  endDate: string | null
  timeKnown: boolean
  priceMin: number
  priceMax: number
  priceStatus: 'free' | 'paid' | 'unknown'
  isFree: boolean
  priceFrom: boolean
  priceGroup: boolean
  priceCondition: PriceCondition | null
  /** « Entrée libre » ou inscription : seulement quand la source l'écrit. */
  entryMode: 'open' | 'registration' | null
  daysKnown: DaysKnown
  sessions: string[]
  sessionMinutes: number | null
  bookingUrl: string | null
  source: string
  sourceUrl: string | null
  status: string
  canonicalSlug: string | null
  saveCount: number
  attendanceCount: number
  updatedAt: string
  /** Ce que dit la billetterie, périmé au bout de quelques jours (lib/events/ticket.ts). */
  ticket: TicketInfo
  /** Le lien de billetterie n'a pas répondu à deux contrôles espacés. */
  linkDead: boolean
  lastSeenAt: string | null
  category: { slug: string; name: string; icon: string | null } | null
  venue: {
    id: string
    name: string
    slug: string
    address: string | null
    city: string
    zipCode: string | null
    arrondissement: string | null
    lat: number | null
    lng: number | null
    website: string | null
  } | null
}

const iso = (d: Date | string | null) => (d == null ? null : d instanceof Date ? d.toISOString() : String(d))

async function load(slug: string): Promise<EventDetail | null> {
  const found = await withStatementTimeout(STATEMENT_TIMEOUT_MS, async (tx) => {
    const rows = await tx
      .select({ event: events, venue: venues, category: categories })
      .from(events)
      .leftJoin(venues, eq(events.venueId, venues.id))
      .leftJoin(categories, eq(events.categoryId, categories.id))
      .where(eq(events.slug, slug))
      .limit(1)
    if (!rows.length) return null
    let canonicalSlug: string | null = null
    if (rows[0].event.canonicalEventId) {
      const canon = await tx.select({ slug: events.slug }).from(events).where(eq(events.id, rows[0].event.canonicalEventId)).limit(1)
      canonicalSlug = canon[0]?.slug ?? null
    }
    return { ...rows[0], canonicalSlug }
  })
  if (!found) return null
  const { event: e, venue: v, category: c, canonicalSlug } = found

  return {
    id: e.id,
    slug: e.slug,
    title: e.title,
    shortTitle: e.shortTitle,
    description: plainText(e.description),
    shortDesc: plainText(e.shortDesc),
    imageUrl: e.imageUrl,
    startDate: iso(e.startDate)!,
    endDate: iso(e.endDate),
    timeKnown: e.timeKnown,
    priceMin: e.priceMin,
    priceMax: e.priceMax,
    priceStatus: e.priceStatus,
    isFree: e.isFree,
    priceFrom: e.priceFrom,
    priceGroup: e.priceGroup,
    priceCondition: e.priceCondition,
    entryMode: e.entryMode,
    daysKnown: e.daysKnown,
    sessions: (e.sessions ?? []).map((d) => new Date(d).toISOString()),
    sessionMinutes: e.sessionMinutes,
    bookingUrl: e.bookingUrl,
    source: e.source,
    sourceUrl: e.sourceUrl,
    status: e.status,
    canonicalSlug,
    saveCount: e.saveCount,
    attendanceCount: e.attendanceCount,
    updatedAt: iso(e.updatedAt)!,
    ticket: { state: e.ticketShown, seenAt: iso(e.ticketShownAt), source: e.ticketShownSource },
    linkDead: e.linkFailures >= LINK_DEAD_AFTER,
    lastSeenAt: iso(e.lastSeenAt),
    category: c ? { slug: c.slug, name: c.name, icon: c.icon } : null,
    venue: v
      ? {
          id: v.id,
          name: v.name,
          slug: v.slug,
          address: v.address,
          city: v.city,
          zipCode: v.zipCode,
          arrondissement: v.arrondissement,
          lat: v.lat == null ? null : Number(v.lat),
          lng: v.lng == null ? null : Number(v.lng),
          website: v.website,
        }
      : null,
  }
}

const cached = unstable_cache(load, ['event-detail-v5'], { revalidate: 1800, tags: ['events'] })

/**
 * Exhibitions published as one row per opening day (9h–19h): the end of the run
 * is the last upcoming day with the same title at the same venue. One indexed
 * lookup (idx_events_venue_id), only for the event page.
 */
export const getRunEnd = unstable_cache(
  async (venueId: string, title: string): Promise<string | null> => {
    const [row] = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
      tx
        .select({ end: sql<Date | string | null>`max(coalesce(${events.endDate}, ${events.startDate}))` })
        .from(events)
        .where(
          and(
            eq(events.venueId, venueId),
            eq(events.status, 'active'),
            sql`lower(${events.title}) = ${title.toLowerCase()}`
          )
        )
    )
    return iso(row?.end ?? null)
  },
  ['event-run-end-v1'],
  { revalidate: 3600, tags: ['events'] }
)

/**
 * Un lieu publié jour par jour (une fiche par jour d'ouverture) : la prochaine ouverture, quand une
 * autre fiche du même titre et du même lieu la donne. `start` est null si son heure n'est pas sûre.
 */
export const getReopening = unstable_cache(
  async (venueId: string, title: string, after: string): Promise<{ start: string | null } | null> => {
    const [row] = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
      tx
        .select({ start: events.startDate, timeKnown: events.timeKnown })
        .from(events)
        .where(and(eq(events.venueId, venueId), eq(events.status, 'active'), sql`lower(${events.title}) = ${title.toLowerCase()}`, sql`${events.startDate} > ${after}::timestamptz`))
        .orderBy(events.startDate)
        .limit(1)
    )
    return row ? { start: row.timeKnown ? iso(row.start) : null } : null
  },
  ['event-reopening-v1'],
  { revalidate: 900, tags: ['events'] }
)

/** Deduplicated within a request (metadata + page) and cached 10 min across requests. */
export const getEventBySlug = cache((slug: string) => withTimeout(cached(slug), 8000, 'getEventBySlug'))
