import { NextRequest, NextResponse } from 'next/server'
import { unstable_cache } from 'next/cache'
import { parseEventParams } from '@/lib/events/params'
import { loadMapRows, withTimeout } from '@/lib/events/query'
import { clientIp, rateLimit } from '@/lib/rate-limit'

/**
 * GET /api/map/list — les sorties de la période, une par ligne, triées par heure. Même période et mêmes
 * filtres que /api/map, sans la zone regardée : l'appareil fait ce tri lui-même.
 */
const load = unstable_cache(loadMapRows, ['map-list-v1'], { revalidate: 300, tags: ['events'] })

export async function GET(req: NextRequest) {
  const rl = rateLimit(`map-list:${clientIp(req.headers)}`, 60, 60_000)
  if (!rl.ok) {
    return NextResponse.json({ error: 'Trop de requêtes, réessaie dans un instant.' }, { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } })
  }
  const query = parseEventParams(req.nextUrl.searchParams)
  if (!query.station) query.near = null
  if (!query.when) query.when = 'week'
  try {
    return NextResponse.json(await withTimeout(load(query), 13_000, 'map-list'), { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=900' } })
  } catch (err) {
    console.error('[api/map/list]', err)
    return NextResponse.json({ error: 'Liste indisponible' }, { status: 503 })
  }
}
