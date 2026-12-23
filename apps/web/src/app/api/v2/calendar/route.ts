import { randomBytes } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { eq, sql } from 'drizzle-orm'
import { calendarFeeds, db } from '@sortir/db'
import { ensureUserRow, errors, getSessionUser, limit } from '@/lib/member/api'
import { absoluteUrl } from '@/lib/site'
import type { CalendarResponse } from '@/lib/api-v2/contract'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'private, no-store' }
const newToken = () => randomBytes(32).toString('base64url')

function body(token: string): CalendarResponse {
  const webcalUrl = absoluteUrl(`/api/calendrier/${token}`).replace(/^https?:/, 'webcal:')
  return { webcalUrl, googleUrl: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}` }
}

/** GET /api/v2/calendar — l'adresse d'agenda du membre, créée au premier appel. */
export async function GET(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const limited = limit(request, 'v2-calendar', 20, 60_000, user.id)
  if (limited) return limited
  try {
    await ensureUserRow(user)
    const [row] = await db
      .insert(calendarFeeds)
      .values({ userId: user.id, token: newToken() })
      .onConflictDoUpdate({ target: calendarFeeds.userId, set: { token: sql`${calendarFeeds.token}` } })
      .returning({ token: calendarFeeds.token })
    return NextResponse.json(body(row.token), { headers: noStore })
  } catch (err) {
    console.error('[api/v2/calendar] GET failed', err)
    return errors.server()
  }
}

/** DELETE /api/v2/calendar — l'ancienne adresse cesse de marcher ; en renvoie une nouvelle. */
export async function DELETE(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const limited = limit(request, 'v2-calendar', 20, 60_000, user.id)
  if (limited) return limited
  try {
    const [row] = await db.update(calendarFeeds).set({ token: newToken(), createdAt: new Date() }).where(eq(calendarFeeds.userId, user.id)).returning({ token: calendarFeeds.token })
    if (!row) return errors.notFound()
    return NextResponse.json(body(row.token), { headers: noStore })
  } catch (err) {
    console.error('[api/v2/calendar] DELETE failed', err)
    return errors.server()
  }
}
