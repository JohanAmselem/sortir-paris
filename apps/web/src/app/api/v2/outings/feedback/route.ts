import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { errors, getSessionUser, idSchema, limit, parseBody } from '@/lib/member/api'
import { saveFeedback } from '@/lib/member/feedback'

export const dynamic = 'force-dynamic'

/** POST /api/v2/outings/feedback {eventId, answer} — « Tu y es allé ? » */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const limited = limit(request, 'v2-feedback', 30, 60_000, user.id)
  if (limited) return limited
  const body = await parseBody(request, z.object({ eventId: idSchema, answer: z.enum(['loved', 'went', 'missed']) }))
  if (!body.ok) return body.response
  try {
    return (await saveFeedback(user.id, body.data.eventId, body.data.answer))
      ? NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } })
      : errors.notFound('Cette sortie n’est pas dans tes sorties passées.')
  } catch (err) {
    console.error('[api/v2/outings/feedback] failed', err)
    return errors.server()
  }
}
