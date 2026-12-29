import { NextRequest, NextResponse } from 'next/server'
import { eq, sql } from 'drizzle-orm'
import { db, newsletterSubscribers } from '@sortir/db'
import { adoptFollows } from '@/lib/letter/lists'
import { cleanFrequency } from '@/lib/letter/frequency'
import { limit } from '@/lib/member/api'

export const dynamic = 'force-dynamic'

/**
 * GET /api/newsletter/confirm?token= — double opt-in confirmation link.
 * Le jeton reste valable après le premier clic : l'antivirus d'une messagerie ouvre
 * souvent le lien avant la personne, qui lirait « lien invalide ». Il est effacé à la
 * désinscription : un vieux lien ne réinscrit jamais.
 */
export async function GET(request: NextRequest) {
  const url = new URL('/newsletter', request.nextUrl.origin)
  const limited = limit(request, 'newsletter-confirm', 20, 10 * 60_000)
  if (limited) return limited

  const token = request.nextUrl.searchParams.get('token') ?? ''
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) {
    url.searchParams.set('confirmation', 'invalide')
    return NextResponse.redirect(url)
  }
  try {
    const updated = await db
      .update(newsletterSubscribers)
      .set({ confirmed: true, confirmedAt: sql`coalesce(${newsletterSubscribers.confirmedAt}, now())`, unsubscribed: false, pausedUntil: null, stoppedReason: null, stoppedAt: null })
      .where(eq(newsletterSubscribers.confirmToken, token))
      .returning()
    const [sub] = updated
    url.searchParams.set('confirmation', sub ? 'ok' : 'invalide')
    if (sub) url.searchParams.set('rythme', cleanFrequency(sub.frequency))
    // Un ancien abonné qui revient a peut-être un compte : ses choix rejoignent sa liste.
    if (sub?.userId) await adoptFollows(sub, sub.userId)
  } catch (err) {
    console.error('[newsletter/confirm] failed', err)
    url.searchParams.set('confirmation', 'erreur')
  }
  return NextResponse.redirect(url)
}
