import { NextRequest, NextResponse } from 'next/server'
import { stopAddress } from '@/lib/letter/store'
import { verifyResendSignature } from '@/lib/resend-webhook'

export const dynamic = 'force-dynamic'

interface ResendEvent {
  type?: string
  data?: { from?: string; to?: string[]; bounce?: { type?: string } }
}

/**
 * POST /api/webhooks/resend — plainte ou adresse morte : plus aucun envoi à cette
 * adresse. Le compte Resend sert aussi Juno : on ignore tout ce qui ne part pas
 * d'une adresse panameclub.fr. Secret : RESEND_WEBHOOK_SECRET.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ error: 'Not configured' }, { status: 503 })
  const raw = await request.text()
  const h = request.headers
  if (!verifyResendSignature(raw, { id: h.get('svix-id'), timestamp: h.get('svix-timestamp'), signature: h.get('svix-signature') }, secret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }
  let event: ResendEvent
  try {
    event = JSON.parse(raw) as ResendEvent
  } catch {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
  }
  const ours = /@([a-z0-9-]+\.)*panameclub\.fr>?\s*$/i.test(event.data?.from ?? '')
  const reason =
    event.type === 'email.complained' ? 'complaint' : event.type === 'email.bounced' && event.data?.bounce?.type !== 'Transient' ? 'bounce' : null
  if (!ours || !reason) return NextResponse.json({ ok: true, ignored: true })
  try {
    let stopped = 0
    for (const to of (event.data?.to ?? []).slice(0, 10)) stopped += (await stopAddress(to, reason)).letter
    return NextResponse.json({ ok: true, stopped })
  } catch (err) {
    console.error('[webhooks/resend] failed', err)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}
