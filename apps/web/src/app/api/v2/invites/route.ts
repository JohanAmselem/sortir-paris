import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { cleanName, createInvite, listInvites } from '@/lib/invites'
import { getCardsByIds } from '@/lib/member/member'
import { errors, getSessionUser, idSchema, jsonError, parseBody } from '@/lib/member/api'
import { deviceSchema, linkHost } from '@/lib/member/link-host'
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

const bodySchema = z.object({ eventId: idSchema, name: z.string().max(80).optional(), device: deviceSchema })

/** POST /api/v2/invites {eventId, name?, device?} — crée (ou retrouve) le lien à partager, avec ou sans compte. */
export async function POST(request: NextRequest) {
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const name = body.data.name ? cleanName(body.data.name) : null
  if (body.data.name && (!name || containsBlockedWords(name))) return errors.badRequest('Écris juste un prénom.')
  try {
    const who = await linkHost(request, body.data.device)
    if ('response' in who) return who.response
    const [event] = await getCardsByIds([body.data.eventId])
    if (!event) return errors.notFound()
    if (effectiveEnd(event) < new Date()) return jsonError(409, 'Cette sortie est terminée.')
    return NextResponse.json(await createInvite(who.host, event, name), { status: 201, headers: noStore })
  } catch (err) {
    console.error('[api/v2/invites] POST failed', err)
    return errors.server()
  }
}
