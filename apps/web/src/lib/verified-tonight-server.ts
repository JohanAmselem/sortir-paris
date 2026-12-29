import 'server-only'
import { and, eq, gte, inArray, sql } from 'drizzle-orm'
import { db, eveningChecks, events } from '@sortir/db'
import { flagOn } from '@/lib/letter/store'
import { getCardsByIds } from '@/lib/member/member'
import { safeUrl } from '@/lib/format'
import { getWindow, parisISODate } from '@/lib/paris-time'
import { TRIAL_EVENINGS, VERIFIED_MAX, checkWindowOpen, evenings, ratingOpen, stillVerified, stopReason, type Evening, type EveningCheck } from './verified-tonight'
import type { CardEvent } from './events/types'

const FLAG = 'sorties_verifiees'

const checksOf = (day: string): Promise<EveningCheck[]> => db.select().from(eveningChecks).where(eq(eveningChecks.day, day)).orderBy(eveningChecks.startDate)

export interface VerifiedCard {
  event: CardEvent
  checkedAt: Date
}

/** Les sorties relues ce soir et encore justes. Vide tant que l'interrupteur est éteint, ou si rien n'a été relu à temps. */
export async function verifiedTonight(now = new Date()): Promise<VerifiedCard[]> {
  if (!(await flagOn(FLAG))) return []
  const checks = await checksOf(parisISODate(now))
  if (!checks.length) return []
  const cards = new Map((await getCardsByIds(checks.map((c) => c.eventId))).map((c) => [c.id, c]))
  return checks.flatMap((c) => {
    const event = cards.get(c.eventId)
    return event && stillVerified(c, event, now) ? [{ event, checkedAt: c.checkedAt }] : []
  }).slice(0, VERIFIED_MAX)
}

export interface EveningControl {
  on: boolean
  open: boolean
  rating: boolean
  checked: Array<{ event: CardEvent; checkedAt: Date; valid: boolean; stillRight: boolean | null }>
  candidates: Array<{ event: CardEvent; url: string }>
  past: Evening[]
  stop: string | null
}

/** Ce que montre la page de contrôle : les relues du soir, celles qu'on peut encore relire, et le bilan de l'essai. */
export async function eveningControl(front: CardEvent[], now = new Date()): Promise<EveningControl> {
  const day = parisISODate(now)
  const [on, all] = await Promise.all([
    flagOn(FLAG),
    db.select().from(eveningChecks).where(gte(eveningChecks.day, sql`${day}::date - ${TRIAL_EVENINGS}::int`)).orderBy(eveningChecks.startDate),
  ])
  const mine = all.filter((c) => c.day === day)
  const cards = new Map((await getCardsByIds(mine.map((c) => c.eventId))).map((c) => [c.id, c]))
  const end = getWindow('tonight', now).end
  const ready = front.filter((e) => {
    const start = new Date(e.startDate)
    return e.timeKnown && e.priceStatus !== 'unknown' && !e.soldOut && !e.film && start > now && start < end && !mine.some((c) => c.eventId === e.id)
  })
  const unique = [...new Map(ready.map((e) => [e.id, e])).values()].slice(0, 8)
  const links = unique.length ? await db.select({ id: events.id, booking: events.bookingUrl, source: events.sourceUrl }).from(events).where(inArray(events.id, unique.map((e) => e.id))) : []
  const past = evenings(all)
  return {
    on,
    open: checkWindowOpen(now),
    rating: ratingOpen(now),
    checked: mine.flatMap((c) => {
      const event = cards.get(c.eventId)
      return event ? [{ event, checkedAt: c.checkedAt, valid: stillVerified(c, event, now), stillRight: c.stillRight }] : []
    }),
    candidates: unique.flatMap((event) => {
      const l = links.find((x) => x.id === event.id)
      const url = safeUrl(l?.booking ?? l?.source ?? null)
      return url ? [{ event, url }] : []
    }),
    past,
    stop: stopReason(past, day),
  }
}

export type CheckResult = 'ok' | 'closed' | 'full' | 'gone'

/** Relue maintenant : l'heure et le prix de la fiche sont gardés avec la preuve. Refusé hors de 18 h - 18 h 30. */
export async function saveEveningCheck(eventId: string, now = new Date()): Promise<CheckResult> {
  if (!checkWindowOpen(now)) return 'closed'
  const day = parisISODate(now)
  const [card] = await getCardsByIds([eventId])
  const [row] = await db.select({ booking: events.bookingUrl, source: events.sourceUrl }).from(events).where(eq(events.id, eventId)).limit(1)
  const proofUrl = safeUrl(row?.booking ?? row?.source ?? null)
  if (!card || !proofUrl || !card.timeKnown || card.priceStatus === 'unknown' || card.soldOut || new Date(card.startDate) <= now || new Date(card.startDate) >= getWindow('tonight', now).end) return 'gone'
  return db.transaction(async (tx) => {
    // Deux gestes en même temps ne font pas quatre sorties.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('evening_checks'))`)
    const today = await tx.select({ id: eveningChecks.eventId }).from(eveningChecks).where(eq(eveningChecks.day, day))
    if (today.length >= VERIFIED_MAX && !today.some((t) => t.id === eventId)) return 'full'
    const seen = { checkedAt: now, proofUrl, startDate: new Date(card.startDate), priceMin: card.priceMin, stillRight: null }
    await tx.insert(eveningChecks).values({ day, eventId, ...seen }).onConflictDoUpdate({ target: [eveningChecks.day, eveningChecks.eventId], set: seen })
    return 'ok'
  })
}

export async function removeEveningCheck(eventId: string, now = new Date()): Promise<void> {
  await db.delete(eveningChecks).where(and(eq(eveningChecks.day, parisISODate(now)), eq(eveningChecks.eventId, eventId)))
}

/** Relue à 19 h : une sortie fausse quitte l'accueil tout de suite et compte dans le bilan. */
export async function rateEveningCheck(eventId: string, right: boolean, now = new Date()): Promise<void> {
  await db.update(eveningChecks).set({ stillRight: right }).where(and(eq(eveningChecks.day, parisISODate(now)), eq(eveningChecks.eventId, eventId)))
}
