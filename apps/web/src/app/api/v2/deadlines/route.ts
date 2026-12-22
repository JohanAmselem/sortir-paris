import { NextResponse } from 'next/server'
import { getDeadlines } from '@/lib/deadlines'

/** GET /api/v2/deadlines — bientôt fini, et billetteries qui ouvrent. */
export async function GET() {
  return NextResponse.json(await getDeadlines(), { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=900' } })
}
