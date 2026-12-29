import { NextResponse, type NextRequest } from 'next/server'
import { inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { db, events, userSaves } from '@sortir/db'
import { LOCAL_SAVES_MAX } from '@/lib/local-saves'
import { ensureUserRow, errors, getSessionUser, idSchema, limit, parseBody } from '@/lib/member/api'
import { syncGamification } from '@/lib/member/member'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({ eventIds: z.array(idSchema).min(1).max(LOCAL_SAVES_MAX) })

/** POST /api/saves/reprise {eventIds} — les sorties gardées sans compte rejoignent le compte (MES-001). */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const limited = limit(request, 'saves-reprise', 6, 60_000, user.id)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  try {
    await ensureUserRow(user)
    // Une sortie retirée du catalogue entre-temps est laissée de côté, sans bloquer les autres.
    const known = await db.select({ id: events.id }).from(events).where(inArray(events.id, body.data.eventIds))
    if (known.length) {
      await db.transaction(async (tx) => {
        const added = await tx
          .insert(userSaves)
          .values(known.map((e) => ({ userId: user.id, eventId: e.id })))
          .onConflictDoNothing()
          .returning({ id: userSaves.eventId })
        if (added.length) {
          await tx
            .update(events)
            .set({ saveCount: sql`${events.saveCount} + 1` })
            .where(inArray(events.id, added.map((a) => a.id)))
        }
      })
      await syncGamification(user.id)
    }
    return NextResponse.json({ done: body.data.eventIds }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('[api/saves/reprise] failed', err)
    return errors.server()
  }
}
