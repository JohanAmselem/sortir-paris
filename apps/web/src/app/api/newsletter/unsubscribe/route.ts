import { NextRequest, NextResponse } from 'next/server'
import { findByManageToken, stopById } from '@/lib/letter/store'
import { limit } from '@/lib/member/api'

export const dynamic = 'force-dynamic'

/**
 * POST — désinscription en un clic (RFC 8058, bouton de Gmail et Yahoo).
 * GET (quelqu'un, ou un antivirus, ouvre le lien) mène à la page, sans rien changer.
 */
export async function POST(request: NextRequest) {
  const limited = limit(request, 'letter-unsubscribe', 60, 60_000)
  if (limited) return limited
  try {
    const sub = await findByManageToken((request.nextUrl.searchParams.get('token') ?? '').slice(0, 100))
    if (sub && !sub.unsubscribed) await stopById(sub.id, 'member')
    return NextResponse.json({ ok: Boolean(sub) }, { status: sub ? 200 : 404, headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[newsletter/unsubscribe] failed', err)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}

export function GET(request: NextRequest) {
  const token = (request.nextUrl.searchParams.get('token') ?? '').slice(0, 100)
  return NextResponse.redirect(new URL(`/newsletter/gerer?token=${encodeURIComponent(token)}&action=stop`, request.url))
}
