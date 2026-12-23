import { NextResponse, type NextRequest } from 'next/server'
import { isRefusedCrawl } from '@/lib/robots-guard'
import { updateSession } from '@/lib/supabase/middleware'

const LISTING = /^\/(agenda|ce-soir|ce-week-end|gratuit|categories|carte|lieux|paris)(\/|$)/

/**
 * Session refresh only where auth matters. Public pages (the vast majority,
 * and every <Link> prefetch) no longer pay a Supabase round-trip.
 * Listings are matched only to turn away robots that ignore robots.txt (no session work).
 */
export async function middleware(request: NextRequest) {
  if (LISTING.test(request.nextUrl.pathname)) {
    return isRefusedCrawl(request.headers.get('user-agent'), request.nextUrl.searchParams)
      ? new NextResponse('Filtered pages are not open to crawlers (see /robots.txt).', { status: 403, headers: { 'X-Robots-Tag': 'noindex' } })
      : NextResponse.next()
  }
  return await updateSession(request)
}

export const config = {
  matcher: [
    '/compte/:path*',
    '/admin/:path*',
    '/login',
    '/mes-sorties',
    '/api/(saves|attendance|reviews|swipe|drop|preferences|taste-quiz|profile|auth|me|views|newsletter|push|spotify)/:path*',
    '/api/v2/(letter|for-you|invites|polls|searches|outings|calendar)/:path*',
    '/api/alerts/settings',
    '/api/v1/me',
    '/suppression-compte',
    '/(agenda|ce-soir|ce-week-end|gratuit|categories|carte|lieux|paris)/:path*',
  ],
}
