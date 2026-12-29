import { NextResponse, type NextRequest } from 'next/server'
import { queryEvents } from '@/lib/events/query'
import { errors, limit } from '@/lib/member/api'
import type { SoonResponse } from '@/lib/api-v2/contract'
import type { CardEvent } from '@/lib/events/types'

const TWO_HOURS = 2 * 3600_000

/** GET /api/v2/soon?lat&lng — ça commence dans les 2 heures, le plus proche d'abord. */
export async function GET(request: NextRequest) {
  const limited = limit(request, 'v2-soon', 60, 60_000)
  if (limited) return limited
  const lat = Number(request.nextUrl.searchParams.get('lat'))
  const lng = Number(request.nextUrl.searchParams.get('lng'))
  if (!(lat > 48.5 && lat < 49.2 && lng > 1.9 && lng < 2.9)) return errors.badRequest('Position hors de Paris et sa banlieue.')
  try {
    const base = { when: 'next3h', near: { lat, lng, radiusKm: 5 }, oneOffOnly: true, excludeOngoing: true, bookable: true, sort: 'distance', limit: 60 } as const
    // Les séances de cinéma ne viennent que compléter : seules, elles prenaient toute la place.
    const [outings, films] = await Promise.all([queryEvents({ ...base, excludeCategories: ['cinema'] }), queryEvents({ ...base, categories: ['cinema'] })])
    const now = Date.now()
    const soon = (e: CardEvent) => {
      const ms = new Date(e.startDate).getTime() - now
      return e.timeKnown && ms > 0 && ms <= TWO_HOURS
    }
    const events = [...outings.events.filter(soon).slice(0, 12), ...films.events.filter(soon).slice(0, 4)]
    return NextResponse.json({ events: events.slice(0, 12) } satisfies SoonResponse, { headers: { 'Cache-Control': 'private, max-age=60' } })
  } catch (err) {
    console.error('[api/v2/soon]', err)
    return errors.server()
  }
}
