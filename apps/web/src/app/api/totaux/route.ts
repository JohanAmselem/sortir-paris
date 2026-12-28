import { NextRequest, NextResponse } from 'next/server'
import { cronAuthorized } from '@/lib/cron-auth'
import { lireTotaux } from '@/lib/totaux'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const PRIVE = { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } }

/** GET /api/totaux[?depuis=AAAA-MM-JJ] — totaux par jour pour le tableau de bord. Bearer TOTAUX_SECRET. */
export async function GET(request: NextRequest) {
  if (!cronAuthorized(request.headers.get('authorization'), process.env.TOTAUX_SECRET ?? '')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, ...PRIVE })
  }
  const depuis = request.nextUrl.searchParams.get('depuis') ?? '2020-01-01'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(depuis) || Number.isNaN(Date.parse(depuis))) {
    return NextResponse.json({ error: 'depuis : AAAA-MM-JJ' }, { status: 400, ...PRIVE })
  }
  try {
    return NextResponse.json(await lireTotaux(depuis), PRIVE)
  } catch (err) {
    console.error('[api/totaux]', err instanceof Error ? err.message : 'erreur inconnue')
    return NextResponse.json({ error: 'Lecture impossible' }, { status: 500, ...PRIVE })
  }
}
