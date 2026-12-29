import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, newsletterSubscribers } from '@sortir/db'
import { addFollow, removeFollow } from '@/lib/letter/follows'
import { cleanFrequency } from '@/lib/letter/frequency'
import { findByManageToken, frequencyChange, nextLetter, saveMemberTastes, stopById } from '@/lib/letter/store'
import { errors, limit, parseBody } from '@/lib/member/api'
import { tastesSchema } from '@/lib/tastes-schema'

export const dynamic = 'force-dynamic'

const token = z.string().max(100)
const bodySchema = z.discriminatedUnion('action', [
  z.object({ token, action: z.enum(['pause', 'resume', 'stop']) }),
  z.object({ token, action: z.literal('tastes'), tastes: tastesSchema }),
  z.object({ token, action: z.literal('frequency'), frequency: z.enum(['weekly', 'biweekly', 'monthly']) }),
  z.object({ token, action: z.literal('follow'), follow: z.union([z.object({ kind: z.literal('venue'), id: z.uuid() }), z.object({ kind: z.literal('artist'), name: z.string().trim().min(1).max(160) })]) }),
  z.object({ token, action: z.literal('unfollow'), follow: z.union([z.object({ kind: z.literal('venue'), id: z.uuid() }), z.object({ kind: z.literal('artist'), id: z.string().min(1).max(160) })]) }),
])

/** POST /api/newsletter/manage — goûts, rythme, lieux et artistes, pause d'un mois, reprise, arrêt : le lien de la lettre suffit. */
export async function POST(request: NextRequest) {
  const limited = limit(request, 'letter-manage', 30, 60_000)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const change = body.data
  const { action } = change
  try {
    const sub = await findByManageToken(change.token)
    if (!sub) return errors.notFound('Ce lien n’est plus valable. Ouvre celui de ta dernière lettre.')
    const mine = eq(newsletterSubscribers.id, sub.id)
    if (action === 'stop') await stopById(sub.id, 'member')
    else if (action === 'pause') await db.update(newsletterSubscribers).set({ pausedUntil: new Date(Date.now() + 30 * 86400_000) }).where(mine)
    else if (action === 'resume') {
      // Ce lien n'arrive que dans la boîte de l'abonné : revenir vaut un nouvel accord.
      await db
        .update(newsletterSubscribers)
        .set({ pausedUntil: null, ...(sub.unsubscribed && sub.confirmedAt ? { unsubscribed: false, confirmed: true, stoppedReason: null, stoppedAt: null, ...frequencyChange(cleanFrequency(sub.frequency)) } : {}) })
        .where(mine)
      return NextResponse.json({ ok: true, nextLetter: await nextLetter(sub) })
    } else if (change.action === 'frequency') {
      await db.update(newsletterSubscribers).set(sub.unsubscribed ? { frequency: change.frequency } : frequencyChange(change.frequency)).where(mine)
      return NextResponse.json({ ok: true, nextLetter: await nextLetter({ id: sub.id, frequency: change.frequency }) })
    } else if (change.action === 'follow') {
      const added = await addFollow(sub, change.follow)
      return added.ok ? NextResponse.json({ ok: true, follow: added.follow }) : errors.badRequest(added.error)
    } else if (change.action === 'unfollow') await removeFollow(sub, change.follow)
    else if (change.action === 'tastes') {
      await db.update(newsletterSubscribers).set(change.tastes).where(mine)
      if (sub.userId) await saveMemberTastes(sub.userId, change.tastes)
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[newsletter/manage] failed', err)
    return errors.server()
  }
}
