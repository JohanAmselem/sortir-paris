import { NextRequest, NextResponse } from 'next/server'
import { ALERT_KINDS, type AlertKind } from '@/lib/alerts'
import { runAlerts } from '@/lib/alerts-server'
import { cronAuthorized } from '@/lib/cron-auth'
import { purgeOldInvites } from '@/lib/invites'
import { purgeOldPolls } from '@/lib/polls'
import { parisParts } from '@/lib/paris-time'
import { purgeOldReports } from '@/lib/reports-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Une alerte ne réveille personne : rien entre 21 h et 9 h, heure de Paris. */
const quietHours = (now: Date) => {
  const { hour } = parisParts(now)
  return hour < 9 || hour >= 21
}

/**
 * POST /api/cron/alerts — artist alerts (new dates, ticket openings, reminders
 * the day before a « J'y vais »). Bearer CRON_SECRET.
 *   ?only=reminder|new_date|on_sale|search|ending (comma-separated) — restrict the kinds
 *   ?dry=1 — what would be sent, without sending or writing anything
 * Called by GitHub Actions after each scrape, and by Vercel Cron during the day
 * (8:00, 8:30 and 16:30 UTC): what a night scrape finds leaves in the morning.
 */
export async function POST(request: NextRequest) {
  if (!cronAuthorized(request.headers.get('authorization'))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const params = request.nextUrl.searchParams
  const dryRun = params.get('dry') === '1'
  const only = params.get('only')
  let kinds: AlertKind[] = ALERT_KINDS
  if (only) {
    kinds = only.split(',').map((s) => s.trim()) as AlertKind[]
    if (!kinds.length || kinds.some((k) => !ALERT_KINDS.includes(k))) {
      return NextResponse.json({ error: `only: ${ALERT_KINDS.join(', ')}` }, { status: 400 })
    }
  }
  if (!dryRun && quietHours(new Date())) {
    return NextResponse.json({ ok: true, skipped: 'quiet_hours' }, { headers: { 'Cache-Control': 'no-store' } })
  }
  try {
    if (!dryRun && kinds.includes('reminder')) {
      await Promise.all([purgeOldInvites(), purgeOldPolls(), purgeOldReports()]).catch((err) => console.error('[cron/alerts] invites purge failed', err))
    }
    const stats = await runAlerts({ dryRun, kinds })
    console.warn('[cron/alerts]', JSON.stringify({ ...stats, preview: stats.preview?.length }))
    return NextResponse.json(stats, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[cron/alerts] failed', err)
    return NextResponse.json({ ok: false, error: 'Alerts run failed' }, { status: 500 })
  }
}

// Vercel Cron calls with GET and the same Bearer CRON_SECRET.
export const GET = POST
