import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { ensureUserRow } from '@/lib/member/api'
import { safeNext } from '@/lib/member/safe-next'
import { pageInscription } from '@/lib/mesure'
import { applyActivatedCookies, consumePendingFollow } from '@/lib/follow-server'
import { PENDING_FOLLOW_COOKIE } from '@/lib/pending-follow'

export const dynamic = 'force-dynamic'

// GET /api/auth/callback — OAuth / magic link callback.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  // Only same-site paths: never `${origin}${next}` with next=@evil.com or //evil.com.
  const next = safeNext(searchParams.get('next'))
  const to = (path: string) => NextResponse.redirect(new URL(path, origin))

  if (!code) return to('/login?error=auth')

  try {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (error) return to(`/login?error=auth&next=${encodeURIComponent(next)}`)

    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return to(`/login?error=auth&next=${encodeURIComponent(next)}`)

    await ensureUserRow(user, pageInscription(next, searchParams.get('depuis')))
    // « Alertes concerts »: the follow asked for before logging in (Google and magic link both land here).
    const pending = request.cookies.get(PENDING_FOLLOW_COOKIE)?.value
    const activated = pending ? await consumePendingFollow(user, pending) : null

    // No onboarding step any more (refonte 2.0, /onboarding redirects home): back where the person was.
    const res = to(next)
    applyActivatedCookies(res, activated, Boolean(pending))
    return res
  } catch (err) {
    console.error('[auth/callback] failed', err)
    return to('/login?error=auth')
  }
}
