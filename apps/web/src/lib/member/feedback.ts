/** « Tu y es allé ? » : la réponse d'un membre pour une sortie passée. */
import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { db, events, outingFeedback, userAttendances, userSaves } from '@sortir/db'
import { effectiveEndSql } from '@/lib/events/query'
import type { OutingAnswer } from '@/lib/api-v2/contract'

export async function feedbackFor(userId: string, eventIds: string[]): Promise<Map<string, OutingAnswer>> {
  if (!eventIds.length) return new Map()
  const rows = await db
    .select({ eventId: outingFeedback.eventId, answer: outingFeedback.answer })
    .from(outingFeedback)
    .where(and(eq(outingFeedback.userId, userId), inArray(outingFeedback.eventId, eventIds)))
  return new Map(rows.map((r) => [r.eventId, r.answer]))
}

/** Seulement une sortie passée qu'on avait gardée ou où l'on allait. */
export async function saveFeedback(userId: string, eventId: string, answer: OutingAnswer): Promise<boolean> {
  const [ok] = await db
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.id, eventId),
        sql`${effectiveEndSql} < now()`,
        sql`(exists (select 1 from ${userSaves} where ${userSaves.userId} = ${userId} and ${userSaves.eventId} = ${events.id})
          or exists (select 1 from ${userAttendances} where ${userAttendances.userId} = ${userId} and ${userAttendances.eventId} = ${events.id}))`
      )
    )
    .limit(1)
  if (!ok) return false
  await db
    .insert(outingFeedback)
    .values({ userId, eventId, answer })
    .onConflictDoUpdate({ target: [outingFeedback.userId, outingFeedback.eventId], set: { answer, createdAt: new Date() } })
  return true
}
