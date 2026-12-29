import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { cleanName } from '@/lib/invites'
import { createPoll, listPolls } from '@/lib/polls'
import { getCardsByIds } from '@/lib/member/member'
import { errors, getSessionUser, idSchema, jsonError, parseBody } from '@/lib/member/api'
import { deviceSchema, linkHost } from '@/lib/member/link-host'
import { effectiveEnd } from '@/lib/paris-time'
import { containsBlockedWords } from '@/lib/review-moderation'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'private, no-store' }

/** GET /api/v2/polls — mes liens à plusieurs choix encore à venir. */
export async function GET() {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  try {
    return NextResponse.json({ polls: await listPolls(user.id) }, { headers: noStore })
  } catch (err) {
    console.error('[api/v2/polls] GET failed', err)
    return errors.server()
  }
}

const bodySchema = z.object({ eventIds: z.array(idSchema).min(1, 'Choisis une sortie.').max(3, 'Trois sorties au plus.'), name: z.string().max(80).optional(), device: deviceSchema, dates: z.record(idSchema, z.iso.datetime({ offset: true })).optional() })

/** POST /api/v2/polls {eventIds: 1 à 3, name?, device?, dates?: {id: séance}} — crée (ou retrouve) le lien à partager, avec ou sans compte. */
export async function POST(request: NextRequest) {
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const ids = [...new Set(body.data.eventIds.map((id) => id.toLowerCase()))]
  const name = body.data.name ? cleanName(body.data.name) : null
  if (body.data.name && (!name || containsBlockedWords(name))) return errors.badRequest('Écris juste un prénom.')
  try {
    const who = await linkHost(request, body.data.device)
    if ('response' in who) return who.response
    const list = await getCardsByIds(ids)
    if (list.length !== ids.length) return errors.notFound('Une de ces sorties n’existe plus.')
    if (list.some((e) => effectiveEnd(e) < new Date())) return jsonError(409, 'Une de ces sorties est terminée.')
    return NextResponse.json(await createPoll(who.host, list, name, body.data.dates), { status: 201, headers: noStore })
  } catch (err) {
    console.error('[api/v2/polls] POST failed', err)
    return errors.server()
  }
}
