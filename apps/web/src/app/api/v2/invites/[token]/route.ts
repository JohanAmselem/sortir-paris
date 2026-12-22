import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { cleanName, getInvite, replyToInvite } from '@/lib/invites'
import { errors, jsonError, limit, parseBody } from '@/lib/member/api'
import { effectiveEnd } from '@/lib/paris-time'
import { containsBlockedWords } from '@/lib/review-moderation'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'private, no-store' }

const bodySchema = z.object({
  key: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  name: z.string().max(80),
  answer: z.enum(['yes', 'maybe', 'no']),
})

/** POST /api/v2/invites/[token] {key, name, answer} — un invité répond (ou change d'avis), sans compte. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const limited = limit(request, 'v2-invite-reply', 10, 60_000)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const name = cleanName(body.data.name)
  if (!name || containsBlockedWords(name)) return errors.badRequest('Écris juste ton prénom.')
  try {
    const { token } = await params
    const invite = await getInvite(token)
    if (!invite) return errors.notFound('Cette invitation n’existe plus.')
    if (effectiveEnd(invite.event) < new Date()) return jsonError(409, 'Cette sortie est terminée.')
    if ((await replyToInvite(invite.id, { ...body.data, name })) === 'full') return jsonError(409, 'Cette invitation a déjà reçu beaucoup de réponses.')
    const fresh = await getInvite(token)
    return NextResponse.json({ replies: fresh?.replies ?? [] }, { headers: noStore })
  } catch (err) {
    console.error('[api/v2/invites/token] failed', err)
    return errors.server()
  }
}
