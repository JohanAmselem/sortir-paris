import { NextResponse, type NextRequest } from 'next/server'
import { eq } from 'drizzle-orm'
import { calendarFeeds, db } from '@sortir/db'
import { eventHref } from '@/components/events/event-card'
import { buildIcs } from '@/lib/ics'
import { limit } from '@/lib/member/api'
import { getAttendingEvents, getSavedEvents } from '@/lib/member/member'
import { mergeOutings } from '@/lib/outings'
import { absoluteUrl } from '@/lib/site'

export const dynamic = 'force-dynamic'

/** GET /api/calendrier/[token] — « Mes sorties » en iCalendar, lu par Apple, Google et Outlook. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const limited = limit(request, 'calendrier', 60, 60_000)
  if (limited) return limited
  if (!/^[A-Za-z0-9_-]{32,80}$/.test(token)) return new NextResponse('Introuvable', { status: 404 })
  try {
    const [feed] = await db.select({ userId: calendarFeeds.userId }).from(calendarFeeds).where(eq(calendarFeeds.token, token)).limit(1)
    if (!feed) return new NextResponse('Introuvable', { status: 404 })
    const [saved, going] = await Promise.all([getSavedEvents(feed.userId), getAttendingEvents(feed.userId)])
    const month = new Date(Date.now() - 30 * 86400_000).toISOString()
    const items = [...mergeOutings(saved.past, going.past).filter((o) => o.event.startDate >= month), ...mergeOutings(saved.upcoming, going.upcoming)]
    const ics = buildIcs(items, { url: (e) => absoluteUrl(eventHref(e)), now: new Date() })
    return new NextResponse(ics, {
      headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="mes-sorties.ics"', 'Cache-Control': 'private, max-age=900', 'X-Robots-Tag': 'noindex' },
    })
  } catch (err) {
    // 503, jamais un agenda vide : le téléphone garderait alors une liste effacée.
    console.error('[api/calendrier]', err)
    return new NextResponse('Indisponible', { status: 503 })
  }
}
