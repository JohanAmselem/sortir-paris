import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { ensureUserRow, errors, getSessionUser, jsonError, limit, parseBody } from '@/lib/member/api'
import { findByEmail, memberLetter, saveMemberTastes, setFrequency, stopById, subscribeMember, syncLetterTastes } from '@/lib/letter/store'
import { tastesSchema } from '@/lib/tastes-schema'
import type { LetterResponse } from '@/lib/api-v2/contract'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'private, no-store' }

/** GET /api/v2/letter — état de la lettre et goûts du membre connecté. */
export async function GET() {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  try {
    return NextResponse.json((await memberLetter(user)) satisfies LetterResponse, { headers: noStore })
  } catch (err) {
    console.error('[api/v2/letter] GET failed', err)
    return errors.server()
  }
}

const bodySchema = z
  .object({
    tastes: tastesSchema.optional(),
    subscribe: z.boolean().optional(),
    frequency: z.enum(['weekly', 'biweekly', 'monthly']).optional(),
    source: z.enum(['site', 'app']).optional(),
  })
  .refine((v) => v.tastes !== undefined || v.subscribe !== undefined || v.frequency !== undefined, { message: 'Rien à modifier.' })

/** PUT /api/v2/letter {tastes?, subscribe?, frequency?} — goûts, rythme et inscription (contrat : lib/api-v2/contract.ts). */
export async function PUT(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const limited = limit(request, 'v2-letter', 30, 60_000, user.id)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const { tastes, subscribe, frequency, source } = body.data
  try {
    await ensureUserRow(user)
    if (tastes) await saveMemberTastes(user.id, tastes)
    if (subscribe === true) {
      if (!user.email || !user.email_confirmed_at) return jsonError(409, 'Confirme d’abord ton adresse e-mail.')
      const current = tastes ?? (await memberLetter(user)).tastes
      await subscribeMember({ id: user.id, email: user.email }, current, source ?? 'site', frequency)
    } else if (subscribe === false && user.email) {
      const sub = await findByEmail(user.email)
      if (sub && !sub.unsubscribed) await stopById(sub.id, 'member')
    } else if (frequency && user.email) await setFrequency(user.email, frequency)
    if (tastes) await syncLetterTastes(user.id, user.email)
    return NextResponse.json((await memberLetter(user)) satisfies LetterResponse, { headers: noStore })
  } catch (err) {
    console.error('[api/v2/letter] PUT failed', err)
    return errors.server()
  }
}
