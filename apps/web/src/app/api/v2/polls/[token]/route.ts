import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { cleanName } from '@/lib/invites'
import { getPoll, replyToPoll } from '@/lib/polls'
import { errors, idSchema, jsonError, limit, parseBody } from '@/lib/member/api'
import { effectiveEnd } from '@/lib/paris-time'
import { containsBlockedWords } from '@/lib/review-moderation'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'private, no-store' }

const bodySchema = z.object({
  key: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  name: z.string().max(80),
  answers: z.record(idSchema, z.enum(['yes', 'maybe', 'no'])),
})

/** POST /api/v2/polls/[token] {key, name, answers} — un invité répond (ou change d'avis), sans compte. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const limited = limit(request, 'v2-poll-reply', 10, 60_000)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const name = cleanName(body.data.name)
  if (!name || containsBlockedWords(name)) return errors.badRequest('Écris juste ton prénom.')
  try {
    const { token } = await params
    const poll = await getPoll(token)
    if (!poll) return errors.notFound('Cette invitation n’existe plus.')
    if (poll.events.every((e) => effectiveEnd(e) < new Date())) return jsonError(409, 'Ces sorties sont terminées.')
    // Seules les sorties de ce lien comptent.
    const answers = Object.fromEntries(poll.events.flatMap((e) => (body.data.answers[e.id] ? [[e.id, body.data.answers[e.id]]] : [])))
    if (!Object.keys(answers).length) return errors.badRequest('Réponds pour au moins une sortie.')
    if ((await replyToPoll(poll.id, { key: body.data.key, name, answers })) === 'full') return jsonError(409, 'Cette invitation a déjà reçu beaucoup de réponses.')
    const fresh = await getPoll(token)
    return NextResponse.json({ replies: fresh?.replies ?? [] }, { headers: noStore })
  } catch (err) {
    console.error('[api/v2/polls/token] failed', err)
    return errors.server()
  }
}
