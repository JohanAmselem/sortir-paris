import 'server-only'
import { and, count, eq, gt, inArray, max, sql } from 'drizzle-orm'
import { catalogChecks, catalogReports, db, events } from '@sortir/db'
import { liveCondition } from '@/lib/events/query'
import type { ReportKind } from './reports'

export const REPORTS_PER_DAY = 10
const KEPT_DAYS = 30

export type ReportResult = 'ok' | 'gone' | 'limit'

/** Garde le signalement, et lui seul : ni la fiche ni son état ne sont écrits ici. */
export async function saveReport(eventId: string, kind: ReportKind, device: string, now = new Date()): Promise<ReportResult> {
  const [live] = await db.select({ id: events.id }).from(events).where(and(eq(events.id, eventId), liveCondition(now))).limit(1)
  if (!live) return 'gone'
  const [today] = await db.select({ n: count() }).from(catalogReports).where(and(eq(catalogReports.device, device), gt(catalogReports.createdAt, new Date(now.getTime() - 86400_000))))
  if (today.n >= REPORTS_PER_DAY) return 'limit'
  await db.insert(catalogReports).values({ eventId, kind, device, createdAt: now }).onConflictDoNothing()
  return 'ok'
}

export interface OpenReport {
  eventId: string
  kind: ReportKind
  n: number
  last: Date
}

/** Les signalements arrivés depuis le dernier « c'est juste ». */
export const openReport = sql`${catalogReports.createdAt} > coalesce((select k.checked_at from ${catalogChecks} k where k.event_id = ${catalogReports.eventId} and k.motif = 'report'), '-infinity'::timestamptz)`

export async function openReports(eventIds: string[]): Promise<OpenReport[]> {
  if (!eventIds.length) return []
  const rows = await db
    .select({ eventId: catalogReports.eventId, kind: catalogReports.kind, n: count(), last: max(catalogReports.createdAt) })
    .from(catalogReports)
    .where(and(inArray(catalogReports.eventId, eventIds), openReport))
    .groupBy(catalogReports.eventId, catalogReports.kind)
  return rows.map((r) => ({ ...r, last: r.last! }))
}

/** Au bout de 30 jours, le signalement et l'empreinte de l'appareil disparaissent. */
export async function purgeOldReports(): Promise<void> {
  await db.execute(sql`delete from ${catalogReports} where created_at < now() - make_interval(days => ${KEPT_DAYS})`)
}
