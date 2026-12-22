import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, newsletterSubscribers } from '@sortir/db'
import { CONSENT_TEXT, findByManageToken, saveMemberTastes, stopById } from '@/lib/letter/store'
import { errors, limit, parseBody } from '@/lib/member/api'
import { tastesSchema } from '@/lib/tastes-schema'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({
  token: z.string().max(100),
  action: z.enum(['tastes', 'pause', 'resume', 'stop']),
  tastes: tastesSchema.optional(),
})

/** POST /api/newsletter/manage — goûts, pause d'un mois, reprise, arrêt : le lien de la lettre suffit. */
export async function POST(request: NextRequest) {
  const limited = limit(request, 'letter-manage', 30, 60_000)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const { token, action, tastes } = body.data
  try {
    const sub = await findByManageToken(token)
    if (!sub) return errors.notFound('Ce lien n’est plus valable. Ouvre celui de ta dernière lettre.')
    const mine = eq(newsletterSubscribers.id, sub.id)
    if (action === 'stop') await stopById(sub.id, 'member')
    else if (action === 'pause') await db.update(newsletterSubscribers).set({ pausedUntil: new Date(Date.now() + 30 * 86400_000) }).where(mine)
    else if (action === 'resume') {
      // Ce lien n'arrive que dans la boîte de l'abonné : revenir vaut un nouvel accord.
      await db
        .update(newsletterSubscribers)
        .set({ pausedUntil: null, ...(sub.unsubscribed && sub.confirmedAt ? { unsubscribed: false, confirmed: true, stoppedReason: null, stoppedAt: null, consentAt: new Date(), consentText: CONSENT_TEXT } : {}) })
        .where(mine)
    } else {
      if (!tastes) return errors.badRequest('Goûts manquants.')
      await db.update(newsletterSubscribers).set(tastes).where(mine)
      if (sub.userId) await saveMemberTastes(sub.userId, tastes)
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[newsletter/manage] failed', err)
    return errors.server()
  }
}
