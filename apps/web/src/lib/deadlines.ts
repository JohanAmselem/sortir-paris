/** « Bientôt fini » et « À réserver » : ce qui demande de se décider. */
import 'server-only'
import { unstable_cache } from 'next/cache'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { categories, events, venues, withStatementTimeout } from '@sortir/db'
import { diversify, getSignatureVenueIds, liveCondition, safeQueryEvents, signatureVenueSql, STATEMENT_TIMEOUT_MS, toCard, ts, bucketNow } from '@/lib/events/query'
import { cardColumns } from '@/lib/member/member'
import type { DeadlinesResponse } from '@/lib/api-v2/contract'

const DAY = 86400_000

async function loadToBook(): Promise<DeadlinesResponse['toBook']> {
  const now = bucketNow()
  const signature = await getSignatureVenueIds()
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({ ...cardColumns, onSaleAt: events.onSaleAt })
      .from(events)
      .leftJoin(venues, eq(events.venueId, venues.id))
      .leftJoin(categories, eq(events.categoryId, categories.id))
      .where(
        and(
          liveCondition(now),
          sql`${events.onSaleAt} between ${ts(new Date(now.getTime() - 7 * DAY))} and ${ts(new Date(now.getTime() + 14 * DAY))}`,
          sql`${events.startDate} > ${ts(new Date(now.getTime() + 14 * DAY))}`,
          inArray(categories.slug, ['concerts', 'festivals', 'spectacles', 'theatre', 'danse', 'soirees'])
        )
      )
      // Grandes salles d'abord : ce sont elles qui se remplissent.
      .orderBy(sql`case when ${signatureVenueSql(signature)} then 0 else 1 end`, sql`${events.imageUrl} is null`, asc(events.startDate), asc(events.id))
      .limit(60)
  )
  const seen = new Set<string>()
  return rows
    .map((r) => ({ event: toCard(r), onSaleAt: new Date(r.onSaleAt!).toISOString() }))
    .filter(({ event }) => {
      const key = event.title.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 12)
}

const cachedToBook = unstable_cache(loadToBook, ['deadlines-to-book-v1'], { revalidate: 900, tags: ['events'] })

export async function getDeadlines(): Promise<DeadlinesResponse> {
  const [ending, toBook] = await Promise.all([
    safeQueryEvents({ categories: ['expos', 'theatre', 'spectacles', 'danse'], runsOnly: true, ongoingOnly: true, runsEndingWithinDays: 14, withImage: true, sort: 'relevance', limit: 30 }),
    cachedToBook().catch((err) => {
      console.error('[deadlines]', err)
      return []
    }),
  ])
  return { ending: diversify(ending.events, 8).sort((a, b) => (a.endDate ?? '').localeCompare(b.endDate ?? '')), toBook }
}
