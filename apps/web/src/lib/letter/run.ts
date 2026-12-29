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
import { maskEmail } from '@/lib/alerts-collect'
import { sendMessage } from '@/lib/email'
import { absoluteUrl, SITE_NAME } from '@/lib/site'
import { tastesToParams, type Tastes } from '@/lib/tastes'
import type { CardEvent } from '@/lib/events/types'
import { composeLetter, DEFAULT_CATEGORIES, letterEvents, MIN_LETTER_EVENTS, poolKeys, type LetterPools } from './compose'
import { followedDates, newSince, type LetterFollow } from './followed'
import { followsOf, loadNewDates } from './follows'
import { cleanFrequency, FREQUENCIES, type Frequency } from './frequency'
import { loadLetterPools } from './pools'
import { renderLetter, type RenderedLetter } from './render'
import { isFirstThursday, isLetterTime, issueOf, letterWindows } from './schedule'
import { flagOn, letterGone, subscriberTastes, type Subscriber } from './store'

const MAX_PER_RUN = 400
const SPACING_MS = 550
const TIME_BUDGET_MS = 240_000
/** Une réservation plus vieille que ça vient d'un passage interrompu : on la reprend. */
const STUCK_MS = 15 * 60_000
/** Sorties des 4 dernières lettres reçues : jamais reproposées. Quatre mois et demi suffisent, même une fois par mois. */
const MEMORY_ISSUES = 4
const MEMORY_DAYS = MEMORY_ISSUES * 35 + 1
const MIN_FRESH_SOURCES = 5

export const letterFrom = () => process.env.LETTER_FROM || process.env.NEWSLETTER_FROM || `${SITE_NAME} <newsletter@panameclub.fr>`
export const manageUrl = (token: string) => absoluteUrl(`/newsletter/gerer?token=${token}`)
const oneClickUrl = (token: string) => absoluteUrl(`/api/newsletter/unsubscribe?token=${token}`)

/** « Voir toutes mes sorties » : l'Agenda de la période, filtré. */
export function agendaUrl(t: Tastes, now: Date, frequency: Frequency = 'weekly'): string {
  const p = tastesToParams(t)
  p.delete('fam')
  // L'Agenda croise ses filtres : « en famille » seul filtre, en plus d'autres goûts il viderait la liste.
  if (t.family && !t.categories.length && !t.genres.length) p.set('mood', 'en-famille')
  if (t.genres.length && !t.categories.length) p.set('cat', 'concerts')
  p.set('when', frequency === 'weekly' ? 'week' : letterWindows(now, frequency).period)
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

export interface BuiltLetter extends RenderedLetter {
  eventIds: string[]
}

export function buildLetter(
  pools: LetterPools,
  tastes: Tastes,
  opts: { token: string; now: Date; sentIds?: string[]; followed?: CardEvent[]; frequency?: Frequency }
): BuiltLetter | null {
  const content = composeLetter(pools, tastes, { sentIds: opts.sentIds, followed: opts.followed, now: opts.now })
  const list = letterEvents(content)
  if (list.length < MIN_LETTER_EVENTS) return null
  const mail = renderLetter(content, tastes, { absoluteUrl, manageUrl: manageUrl(opts.token), allUrl: agendaUrl(tastes, opts.now, opts.frequency) }, opts.now, opts.frequency)
  return { ...mail, eventIds: list.map((e) => e.id) }
}

/** Toutes les listes utiles pour ces abonnés (la découverte pioche dans les catégories par défaut). */
const keysFor = (list: Tastes[]) => [...new Set([...DEFAULT_CATEGORIES.map((c) => `cat:${c}`), ...list.flatMap(poolKeys)])]

/** Assez pour que les sorties déjà envoyées ne vident pas la rubrique : composeLetter en garde quatre. */
const FOLLOWED_CANDIDATES = 24
const datesFor = (follows: LetterFollow[], dates: Awaited<ReturnType<typeof loadNewDates>>, last: string | null, now: Date) =>
  followedDates(follows, dates, newSince(last, now), now, FOLLOWED_CANDIDATES)

/** Aperçu ou essai : une lettre pour des goûts, un rythme et une liste donnés, sans rien écrire. */
export async function previewLetter(tastes: Tastes, opts: { now?: Date; frequency?: Frequency; follows?: LetterFollow[] } = {}): Promise<BuiltLetter | null> {
  const { now = new Date(), frequency = 'weekly', follows = [] } = opts
  const [{ pools }, dates] = await Promise.all([loadLetterPools(keysFor([tastes]), now, frequency), loadNewDates(follows, now)])
  return buildLetter(pools, tastes, { token: '0'.repeat(64), now, frequency, followed: datesFor(follows, dates, null, now) })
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

/** Qui reçoit une lettre ce jeudi : la même règle que `isDue`, en SQL pour ne lire que les abonnés du jour. */
const dueThisThursday = (issue: string) =>
  or(
    eq(newsletterSubscribers.frequency, 'weekly'),
    isFirstThursday(issue) ? eq(newsletterSubscribers.frequency, 'monthly') : undefined,
    and(
      eq(newsletterSubscribers.frequency, 'biweekly'),
      sql`not exists (select 1 from newsletter_deliveries prev where prev.subscriber_id = ${newsletterSubscribers.id}
        and prev.issue < ${issue}::date and prev.issue > ${issue}::date - 14 and prev.status in ('sent', 'reserved'))`
    )
  )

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
        or(isNull(newsletterDeliveries.subscriberId), reservable(now)),
        dueThisThursday(issue)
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

  // Une réserve par rythme : la lettre du mois ne regarde pas les mêmes jours que celle de la semaine.
  const pools = new Map<Frequency, LetterPools>()
  for (const { value } of FREQUENCIES) {
    const mine = due.filter((s) => cleanFrequency(s.frequency) === value)
    if (!mine.length) continue
    const loaded = await loadLetterPools(keysFor(mine.map(subscriberTastes)), now, value)
    // Une lettre incomplète ne se rattrape pas : mieux vaut attendre le passage suivant.
    if (loaded.failed.length) return { ...stats, ok: false, skipped: 'catalogue_error' }
    pools.set(value, loaded.pools)
  }
  let follows: Map<string, LetterFollow[]>
  let dates: Awaited<ReturnType<typeof loadNewDates>>
  try {
    follows = await followsOf(due)
    dates = await loadNewDates([...follows.values()].flat(), now)
  } catch (err) {
    console.error('[letter] follows failed', err)
    return { ...stats, ok: false, skipped: 'catalogue_error' }
  }

  const history = await db
    .select({ id: newsletterDeliveries.subscriberId, issue: newsletterDeliveries.issue, eventIds: newsletterDeliveries.eventIds })
    .from(newsletterDeliveries)
    .where(
      and(
        inArray(newsletterDeliveries.subscriberId, due.map((s) => s.id)),
        letterGone,
        lt(newsletterDeliveries.issue, issue),
        gte(newsletterDeliveries.issue, issueOf(new Date(now.getTime() - MEMORY_DAYS * 86400_000)))
      )
    )
    .orderBy(desc(newsletterDeliveries.issue))
  const before = new Map<string, typeof history>()
  for (const h of history) before.set(h.id, [...(before.get(h.id) ?? []), h])

  for (const s of due) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      stats.stoppedEarly = true
      break
    }
    const frequency = cleanFrequency(s.frequency)
    const past = before.get(s.id) ?? []
    const letter = buildLetter(pools.get(frequency)!, subscriberTastes(s), {
      token: s.manageToken,
      now,
      frequency,
      sentIds: past.slice(0, MEMORY_ISSUES).flatMap((h) => h.eventIds),
      followed: datesFor(follows.get(s.id) ?? [], dates, past[0]?.issue ?? null, now),
    })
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

