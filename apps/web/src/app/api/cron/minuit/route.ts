import { revalidatePath } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { cronAuthorized } from '@/lib/cron-auth'
import { checkHomeDay } from '@/lib/home-day'
import { SITE_URL } from '@/lib/site'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * POST /api/cron/minuit : l'accueil change de jour à l'heure de Paris (ACC-007). Bearer CRON_SECRET.
 * Vercel Cron, en UTC, été comme hiver : à 0 h et à 4 h la copie gardée en mémoire est jetée,
 * cinq minutes plus tard la page servie est relue et sa date comparée à celle du jour (?verifier=1).
 * Next ne jette une copie qu'à la fin de l'appel : la vérification repasse donc par un appel à part.
 */
export async function POST(request: NextRequest) {
  const auth = request.headers.get('authorization')
  if (!cronAuthorized(auth)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const headers = { 'Cache-Control': 'no-store' }
  if (request.nextUrl.searchParams.get('verifier') !== '1') {
    revalidatePath('/')
    return NextResponse.json({ ok: true }, { headers })
  }
  try {
    const base = process.env.VERCEL ? SITE_URL : request.nextUrl.origin
    const get = (path: string, init?: RequestInit) => fetch(new URL(path, base), { ...init, cache: 'no-store', signal: AbortSignal.timeout(20_000) })
    const read = async () => {
      const res = await get('/')
      if (!res.ok) throw new Error(`accueil : ${res.status}`)
      return res.text()
    }
    const result = await checkHomeDay(read, async () => void (await get('/api/cron/minuit', { method: 'POST', headers: { authorization: auth! } })))
    if (!result.ok || result.rebuilt) console.error('[cron/minuit] accueil de la veille', JSON.stringify(result))
    return NextResponse.json(result, { status: result.ok ? 200 : 500, headers })
  } catch (err) {
    console.error('[cron/minuit]', err)
    return NextResponse.json({ ok: false }, { status: 500, headers })
  }
}

export const GET = POST
