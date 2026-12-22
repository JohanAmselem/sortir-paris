import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { cleanName, createInvite, listInvites } from '@/lib/invites'
import { getCardsByIds } from '@/lib/member/member'
import { ensureUserRow, errors, getSessionUser, idSchema, jsonError, limit, parseBody } from '@/lib/member/api'
import { effectiveEnd } from '@/lib/paris-time'
import { containsBlockedWords } from '@/lib/review-moderation'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'private, no-store' }

/** GET /api/v2/invites — mes « On y va ? » à venir, avec les réponses. */
export async function GET() {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  try {
    return NextResponse.json(await listInvites(user.id), { headers: noStore })
  } catch (err) {
    console.error('[api/v2/invites] GET failed', err)
    return errors.server()
  }
}

const bodySchema = z.object({ eventId: idSchema, name: z.string().max(80).optional() })

/** POST /api/v2/invites {eventId, name?} — crée (ou retrouve) le lien à partager. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const limited = limit(request, 'v2-invites', 20, 60_000, user.id)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const name = body.data.name ? cleanName(body.data.name) : null
  if (body.data.name && (!name || containsBlockedWords(name))) return errors.badRequest('Écris juste un prénom.')
  try {
    await ensureUserRow(user)
    const [event] = await getCardsByIds([body.data.eventId])
    if (!event) return errors.notFound()
    if (effectiveEnd(event) < new Date()) return jsonError(409, 'Cette sortie est terminée.')
    return NextResponse.json(await createInvite(user.id, event, name), { status: 201, headers: noStore })
  } catch (err) {
    console.error('[api/v2/invites] POST failed', err)
    return errors.server()
  }
}
