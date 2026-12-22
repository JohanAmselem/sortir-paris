/**
 * Envoi de la lettre, appelé toutes les 10 minutes le jeudi par /api/cron/letter.
 *
 * Jamais deux fois : la ligne (abonné, numéro) est réservée AVANT l'envoi, et la
 * même clé d'idempotence part chez Resend. Un envoi refusé est repris au passage
 * suivant avec la même clé. Rien ne part si l'interrupteur est éteint, hors du
 * créneau, ou si la collecte n'est pas fraîche.
 */
import 'server-only'
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { db, ingestionLogs, newsletterDeliveries, newsletterSubscribers } from '@sortir/db'
import { getFollowFeed } from '@/lib/member/follows'
import { maskEmail } from '@/lib/alerts-collect'
import { sendMessage } from '@/lib/email'
import { absoluteUrl, SITE_NAME } from '@/lib/site'
import { tastesToParams, type Tastes } from '@/lib/tastes'
import type { CardEvent } from '@/lib/events/types'
import { composeLetter, DEFAULT_CATEGORIES, letterEvents, MIN_LETTER_EVENTS, poolKeys, type LetterPools } from './compose'
import { loadLetterPools } from './pools'
import { renderLetter, type RenderedLetter } from './render'
import { isLetterTime, issueOf } from './schedule'
import { flagOn, subscriberTastes, type Subscriber } from './store'

const MAX_PER_RUN = 400
const SPACING_MS = 550
const TIME_BUDGET_MS = 240_000
/** Une réservation plus vieille que ça vient d'un passage interrompu : on la reprend. */
const STUCK_MS = 15 * 60_000
/** Sorties des 4 dernières lettres : jamais reproposées. */
const MEMORY_ISSUES = 4
const MIN_FRESH_SOURCES = 5

export const letterFrom = () => process.env.LETTER_FROM || process.env.NEWSLETTER_FROM || `${SITE_NAME} <newsletter@panameclub.fr>`
export const manageUrl = (token: string) => absoluteUrl(`/newsletter/gerer?token=${token}`)
const oneClickUrl = (token: string) => absoluteUrl(`/api/newsletter/unsubscribe?token=${token}`)

/** « Voir toutes mes sorties » : l'Agenda de la semaine, filtré. */
export function agendaUrl(t: Tastes): string {
  const p = tastesToParams(t)
  p.delete('fam')
  // L'Agenda croise ses filtres : « en famille » seul filtre, en plus d'autres goûts il viderait la liste.
  if (t.family && !t.categories.length && !t.genres.length) p.set('mood', 'en-famille')
  if (t.genres.length && !t.categories.length) p.set('cat', 'concerts')
  p.set('when', 'week')
  return absoluteUrl(`/agenda?${p}`)
}

/** La collecte a-t-elle tourné depuis 36 h, pour assez de sources ? */
export async function catalogueFresh(now: Date): Promise<{ ok: boolean; sources: number }> {
  const [r] = await db
    .select({ n: sql<number>`count(distinct ${ingestionLogs.source})::int` })
    .from(ingestionLogs)
    .where(and(inArray(ingestionLogs.status, ['success', 'partial']), gte(ingestionLogs.finishedAt, new Date(now.getTime() - 36 * 3600_000))))
  const sources = Number(r?.n ?? 0)
  return { ok: sources >= MIN_FRESH_SOURCES, sources }
}

/** Nouvelles dates des artistes suivis, ajoutées depuis la dernière lettre (membres). */
async function artistDates(userId: string | null, now: Date): Promise<CardEvent[]> {
  if (!userId) return []
  try {
    const feed = await getFollowFeed(userId)
    const since = new Date(now.getTime() - 7 * 86400_000).toISOString()
    return feed.groups
      .filter((g) => g.follow.kind === 'artist')
      .flatMap((g) => g.matches.filter((m) => m.addedAt >= since).slice(0, 2).map((m) => ({ ...m.event, reason: `Tu suis ${g.follow.label}` })))
  } catch (err) {
    console.error('[letter] follows failed', err)
    return []
  }
}

export interface BuiltLetter extends RenderedLetter {
  eventIds: string[]
}

export function buildLetter(
  pools: LetterPools,
  tastes: Tastes,
  opts: { token: string; now: Date; sentIds?: string[]; artists?: CardEvent[] }
): BuiltLetter | null {
  const content = composeLetter(pools, tastes, { sentIds: opts.sentIds, artists: opts.artists, now: opts.now })
  const list = letterEvents(content)
  if (list.length < MIN_LETTER_EVENTS) return null
  const mail = renderLetter(content, tastes, { absoluteUrl, manageUrl: manageUrl(opts.token), allUrl: agendaUrl(tastes) }, opts.now)
  return { ...mail, eventIds: list.map((e) => e.id) }
}

/** Toutes les listes utiles pour ces abonnés (la découverte pioche dans les catégories par défaut). */
const keysFor = (list: Tastes[]) => [...new Set([...DEFAULT_CATEGORIES.map((c) => `cat:${c}`), ...list.flatMap(poolKeys)])]

/** Aperçu ou essai : une lettre pour des goûts donnés, sans rien écrire. */
export async function previewLetter(tastes: Tastes, now = new Date(), userId: string | null = null): Promise<BuiltLetter | null> {
  const [{ pools }, artists] = await Promise.all([loadLetterPools(keysFor([tastes]), now), artistDates(userId, now)])
  return buildLetter(pools, tastes, { token: '0'.repeat(64), now, artists })
}

export interface LetterStats {
  ok: boolean
  issue: string
  dryRun: boolean
  skipped?: 'switched_off' | 'not_the_time' | 'stale_catalogue' | 'not_configured' | 'catalogue_error'
  freshSources?: number
  due: number
  sent: number
  failed: number
  tooFew: number
  stoppedEarly: boolean
  preview?: Array<{ to: string; subject: string; events: number }>
}

const reservable = (now: Date) =>
  or(eq(newsletterDeliveries.status, 'failed'), and(eq(newsletterDeliveries.status, 'reserved'), lt(newsletterDeliveries.createdAt, new Date(now.getTime() - STUCK_MS))))

async function dueSubscribers(issue: string, now: Date): Promise<Subscriber[]> {
  const rows = await db
    .select({ s: newsletterSubscribers })
    .from(newsletterSubscribers)
    .leftJoin(newsletterDeliveries, and(eq(newsletterDeliveries.subscriberId, newsletterSubscribers.id), eq(newsletterDeliveries.issue, issue)))
    .where(
      and(
        eq(newsletterSubscribers.confirmed, true),
        eq(newsletterSubscribers.unsubscribed, false),
        or(isNull(newsletterSubscribers.pausedUntil), lte(newsletterSubscribers.pausedUntil, now)),
        or(isNull(newsletterDeliveries.subscriberId), reservable(now))
      )
    )
    .orderBy(asc(newsletterSubscribers.createdAt), asc(newsletterSubscribers.id))
    .limit(MAX_PER_RUN)
  return rows.map((r) => r.s)
}

/** Réserve la ligne ; false = un autre passage s'en occupe ou l'a déjà envoyée. */
async function reserve(subscriberId: string, issue: string, eventIds: string[], now: Date): Promise<boolean> {
  const rows = await db
    .insert(newsletterDeliveries)
    .values({ subscriberId, issue, eventIds, createdAt: now })
    .onConflictDoUpdate({
      target: [newsletterDeliveries.subscriberId, newsletterDeliveries.issue],
      set: { status: 'reserved', eventIds, createdAt: now },
      setWhere: reservable(now),
    })
    .returning({ id: newsletterDeliveries.subscriberId })
  return rows.length > 0
}

const setDelivery = (subscriberId: string, issue: string, set: Partial<typeof newsletterDeliveries.$inferInsert>) =>
  db.update(newsletterDeliveries).set(set).where(and(eq(newsletterDeliveries.subscriberId, subscriberId), eq(newsletterDeliveries.issue, issue)))

export async function runLetter(opts: { dryRun: boolean; now?: Date }): Promise<LetterStats> {
  const started = Date.now()
  const now = opts.now ?? new Date()
  const issue = issueOf(now)
  const stats: LetterStats = { ok: true, issue, dryRun: opts.dryRun, due: 0, sent: 0, failed: 0, tooFew: 0, stoppedEarly: false }
  if (!opts.dryRun) {
    if (!isLetterTime(now)) return { ...stats, skipped: 'not_the_time' }
    if (!(await flagOn('letter'))) return { ...stats, skipped: 'switched_off' }
    if (!process.env.RESEND_API_KEY) return { ...stats, ok: false, skipped: 'not_configured' }
  }
  const fresh = await catalogueFresh(now)
  stats.freshSources = fresh.sources
  if (!fresh.ok) return { ...stats, ok: false, skipped: 'stale_catalogue' }

  const due = await dueSubscribers(issue, now)
  stats.due = due.length
  if (!due.length) return stats

  const { pools, failed } = await loadLetterPools(keysFor(due.map(subscriberTastes)), now)
  // Une lettre incomplète ne se rattrape pas : mieux vaut attendre le passage suivant.
  if (failed.length) return { ...stats, ok: false, skipped: 'catalogue_error' }

  const history = await db
    .select({ id: newsletterDeliveries.subscriberId, eventIds: newsletterDeliveries.eventIds })
    .from(newsletterDeliveries)
    .where(
      and(
        inArray(newsletterDeliveries.subscriberId, due.map((s) => s.id)),
        lt(newsletterDeliveries.issue, issue),
        gte(newsletterDeliveries.issue, issueOf(new Date(now.getTime() - (MEMORY_ISSUES * 7 + 1) * 86400_000)))
      )
    )
    .orderBy(desc(newsletterDeliveries.issue))
  const sentBefore = new Map<string, string[]>()
  for (const h of history) sentBefore.set(h.id, [...(sentBefore.get(h.id) ?? []), ...h.eventIds])

  for (const s of due) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      stats.stoppedEarly = true
      break
    }
    const tastes = subscriberTastes(s)
    const letter = buildLetter(pools, tastes, { token: s.manageToken, now, sentIds: sentBefore.get(s.id), artists: await artistDates(s.userId, now) })
    if (opts.dryRun) {
      if (!letter) stats.tooFew++
      else (stats.preview ??= []).push({ to: maskEmail(s.email), subject: letter.subject, events: letter.eventIds.length })
      continue
    }
    if (!(await reserve(s.id, issue, letter?.eventIds ?? [], now))) continue
    if (!letter) {
      stats.tooFew++
      await setDelivery(s.id, issue, { status: 'skipped' })
      continue
    }
    const r = await sendMessage({
      from: letterFrom(),
      to: s.email,
      subject: letter.subject,
      html: letter.html,
      text: letter.text,
      unsubscribeUrl: oneClickUrl(s.manageToken),
      idempotencyKey: `lettre-${issue}-${s.id}`,
    })
    if (r.ok) {
      stats.sent++
      await setDelivery(s.id, issue, { status: 'sent', messageId: r.id, sentAt: new Date() })
    } else {
      stats.failed++
      // Refus définitif (adresse invalide) : 'skipped', on n'insiste pas ce jeudi.
      await setDelivery(s.id, issue, { status: r.reason === 'rejected' ? 'skipped' : 'failed' })
    }
    await new Promise((res) => setTimeout(res, SPACING_MS))
  }
  return stats
}

