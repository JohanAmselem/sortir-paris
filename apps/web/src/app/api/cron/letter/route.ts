import { NextRequest, NextResponse } from 'next/server'
import { cronAuthorized } from '@/lib/cron-auth'
import { runLetter } from '@/lib/letter/run'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/**
 * POST /api/cron/letter — « La lettre Paname ». Bearer CRON_SECRET.
 *   ?dry=1 — ce qui partirait (adresses masquées), sans rien envoyer ni écrire.
 * Vercel Cron appelle toutes les 10 minutes le jeudi de 9 h à 12 h 50 UTC ;
 * l'envoi n'a lieu qu'entre 11 h et 14 h, heure de Paris, et si la lettre est allumée.
 */
export async function POST(request: NextRequest) {
  if (!cronAuthorized(request.headers.get('authorization'))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const stats = await runLetter({ dryRun: request.nextUrl.searchParams.get('dry') === '1' })
    console.warn('[cron/letter]', JSON.stringify({ ...stats, preview: stats.preview?.length }))
    return NextResponse.json(stats, { status: stats.ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[cron/letter] failed', err)
    return NextResponse.json({ ok: false, error: 'Letter run failed' }, { status: 500 })
  }
}

export const GET = POST
