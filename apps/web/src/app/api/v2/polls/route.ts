import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { cleanName } from '@/lib/invites'
import { createPoll, listPolls } from '@/lib/polls'
import { getCardsByIds } from '@/lib/member/member'
import { ensureUserRow, errors, getSessionUser, idSchema, jsonError, limit, parseBody } from '@/lib/member/api'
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

const bodySchema = z.object({ eventIds: z.array(idSchema).min(2, 'Choisis au moins deux sorties.').max(3, 'Trois sorties au plus.'), name: z.string().max(80).optional() })

/** POST /api/v2/polls {eventIds: 2 ou 3, name?} — crée (ou retrouve) le lien à partager. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const limited = limit(request, 'v2-polls', 20, 60_000, user.id)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const ids = [...new Set(body.data.eventIds.map((id) => id.toLowerCase()))]
  if (ids.length < 2) return errors.badRequest('Choisis au moins deux sorties.')
  const name = body.data.name ? cleanName(body.data.name) : null
  if (body.data.name && (!name || containsBlockedWords(name))) return errors.badRequest('Écris juste un prénom.')
  try {
    await ensureUserRow(user)
    const list = await getCardsByIds(ids)
    if (list.length !== ids.length) return errors.notFound('Une de ces sorties n’existe plus.')
    if (list.some((e) => effectiveEnd(e) < new Date())) return jsonError(409, 'Une de ces sorties est terminée.')
    return NextResponse.json(await createPoll(user.id, list, name), { status: 201, headers: noStore })
  } catch (err) {
    console.error('[api/v2/polls] POST failed', err)
    return errors.server()
  }
}
