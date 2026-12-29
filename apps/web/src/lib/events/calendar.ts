/**
 * Agenda counters: how many outings per month (next 18 months) and per day of a
 * month, for the same filters as the listing. One-off events only — long runs
 * (exhibitions, seasons) would count every day and are shown apart.
 * Cinema séances count once per film and per day/month, like the cards.
 */
import 'server-only'
import { unstable_cache } from 'next/cache'
import { events, venues, categories, withStatementTimeout } from '@sortir/db'
import { and, eq, sql } from 'drizzle-orm'
import { getMonthWindow, nextMonthKeys, parisDate } from '@/lib/paris-time'
import { STATEMENT_TIMEOUT_MS, bucketNow, buildConditions, filmKeySql, ts, undatedRunSql, withTimeout } from './query'
import type { EventQuery } from './types'

export interface MonthCount {
  key: string
  n: number
}
export interface DayCount {
  key: string
  n: number
}

export const AGENDA_MONTHS = 18

/** Paris "night day" of a start date: a 01:00 concert belongs to the evening before. */
const nightShift = sql`(s.at at time zone 'Europe/Paris' - interval '4 hours')`
/** Chaque séance connue compte à son jour, comme dans la liste ; sinon le début de la fiche. */
const sessionDates = sql`lateral unnest(coalesce(${events.sessions}, array[${events.startDate}])) as s(at)`
const countExpr = sql<number>`(count(distinct ${events.id}) filter (where ${categories.slug} is distinct from 'cinema')
  + count(distinct ${filmKeySql}) filter (where ${categories.slug} = 'cinema'))::int`

/**
 * Filters of the listing, without its window, cursor or paging. Counts what
 * STARTS each month or day (runs included), like the Agenda's day list.
 * Positions are rounded to ~100 m so "près de moi" hits the cache.
 */
function filtersOnly(q: EventQuery): EventQuery {
  const near = q.near ? { lat: Math.round(q.near.lat * 1000) / 1000, lng: Math.round(q.near.lng * 1000) / 1000, radiusKm: q.near.radiusKm } : null
  return { ...q, near, when: null, cursor: null, offset: 0, limit: undefined, sort: undefined, oneOffOnly: false, runsOnly: false, excludeOngoing: false, ongoingOnly: false }
}

async function loadMonthCounts(q: EventQuery): Promise<MonthCount[]> {
  const now = bucketNow()
  const keys = nextMonthKeys(AGENDA_MONTHS, now)
  const last = keys.at(-1)!.split('-').map(Number)
  const end = parisDate(last[0], last[1] + 1, 1, 4)
  const { where } = buildConditions(filtersOnly(q), now)
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({ key: sql<string>`to_char(${nightShift}, 'YYYY-MM')`, n: countExpr })
      .from(events)
      .leftJoin(venues, eq(events.venueId, venues.id))
      .leftJoin(categories, eq(events.categoryId, categories.id))
      .innerJoin(sessionDates, sql`true`)
      .where(and(where, sql`not ${undatedRunSql}`, sql`s.at >= ${ts(now)}`, sql`s.at < ${ts(end)}`))
      .groupBy(sql`1`)
  )
  const byKey = new Map(rows.map((r) => [String(r.key), Number(r.n)]))
  return keys.map((key) => ({ key, n: byKey.get(key) ?? 0 }))
}

async function loadDayCounts(q: EventQuery, month: string): Promise<DayCount[]> {
  const now = bucketNow()
  const w = getMonthWindow(month, now)
  if (!w) return []
  const { where } = buildConditions(filtersOnly(q), now)
  const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({ key: sql<string>`to_char(${nightShift}, 'YYYY-MM-DD')`, n: countExpr })
      .from(events)
      .leftJoin(venues, eq(events.venueId, venues.id))
      .leftJoin(categories, eq(events.categoryId, categories.id))
      .innerJoin(sessionDates, sql`true`)
      .where(and(where, sql`not ${undatedRunSql}`, sql`s.at >= ${ts(w.start)}`, sql`s.at < ${ts(w.end)}`))
      .groupBy(sql`1`)
      .orderBy(sql`1`)
  )
  return rows.map((r) => ({ key: String(r.key), n: Number(r.n) }))
}

const cachedMonths = unstable_cache(loadMonthCounts, ['agenda-months-v2'], { revalidate: 900, tags: ['events'] })
const cachedDays = unstable_cache(loadDayCounts, ['agenda-days-v2'], { revalidate: 900, tags: ['events'] })

// La lecture la plus lourde de l'Agenda, refaite pour chaque combinaison de filtres : gardée
// aussi en mémoire, et partagée quand plusieurs visites la demandent en même temps.
const MONTHS_MEMORY_MS = 15 * 60_000
const MONTHS_MEMORY_MAX = 200
const monthsMemory = new Map<string, { at: number; counts: Promise<MonthCount[]> }>()

export function getMonthCounts(q: EventQuery): Promise<MonthCount[]> {
  const filters = filtersOnly(q)
  const key = JSON.stringify(filters)
  const hit = monthsMemory.get(key)
  if (hit && Date.now() - hit.at < MONTHS_MEMORY_MS) return hit.counts
  const counts = withTimeout(cachedMonths(filters), STATEMENT_TIMEOUT_MS + 1500, 'monthCounts')
  monthsMemory.delete(key)
  monthsMemory.set(key, { at: Date.now(), counts })
  if (monthsMemory.size > MONTHS_MEMORY_MAX) monthsMemory.delete(monthsMemory.keys().next().value!)
  // Un échec ne reste pas en mémoire.
  counts.catch(() => monthsMemory.get(key)?.counts === counts && monthsMemory.delete(key))
  return counts
}

export function getDayCounts(q: EventQuery, month: string): Promise<DayCount[]> {
  return withTimeout(cachedDays(filtersOnly(q), month), STATEMENT_TIMEOUT_MS + 1500, 'dayCounts')
}
