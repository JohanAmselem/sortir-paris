/** « On y va ? » : un lien à partager, des réponses sans compte. */
import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db, eventInviteReplies, eventInvites, eventPolls, events, users } from '@sortir/db'
import { effectiveEndSql } from '@/lib/events/query'
import { getCardsByIds } from '@/lib/member/member'
import { formatLongDay, formatTime, isLongRun } from '@/lib/paris-time'
import { absoluteUrl } from '@/lib/site'
import type { CardEvent } from '@/lib/events/types'
import type { InviteAnswer, InviteReply, InviteResponse, InvitesResponse } from '@/lib/api-v2/contract'

export const MAX_REPLIES = 60
export const isInviteToken = (t: string) => /^[A-Za-z0-9_-]{12,40}$/.test(t)

/** Qui propose : un membre, ou un appareil sans compte (PAR-003). */
export type LinkHost = { userId: string; device?: undefined } | { userId?: undefined; device: string }

/** Sans compte : dix liens par appareil et par jour. */
export const DEVICE_LINKS_PER_DAY = 10

/** Le numéro tiré au hasard dans le navigateur n'est jamais gardé tel quel. */
export const deviceHash = (key: string) => createHash('sha256').update(key).digest('hex')

export async function deviceLinksToday(device: string): Promise<number> {
  const [row] = await db.execute<{ n: number }>(sql`
    select (select count(*) from ${eventInvites} where device_key = ${device} and created_at > now() - interval '1 day')::int
      + (select count(*) from ${eventPolls} where device_key = ${device} and created_at > now() - interval '1 day')::int as n`)
  return Number(row?.n ?? 0)
}

/** Le prénom affiché : celui du compte ; sans compte, « Un ami ». */
export async function hostNameOf(host: LinkHost, name: string | null): Promise<string> {
  if (!host.userId) return 'Un ami'
  if (name) return name
  const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, host.userId)).limit(1)
  return cleanName(u?.name?.split(/\s+/)[0]) ?? 'Un ami'
}

/** Un prénom : une ligne, sans adresse web, 40 signes au plus. */
export function cleanName(raw: string | null | undefined): string | null {
  const s = (raw ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim()
  return s && !/https?:|www\.|\.(com|fr|net|org|io)\b/i.test(s) ? s : null
}

export function inviteMessage(e: CardEvent, url: string, now = new Date()): string {
  const start = new Date(e.startDate)
  const when = isLongRun(e) ? null : `${formatLongDay(start, now)}${e.timeKnown ? ` à ${formatTime(start)}` : ''}`
  return `On y va ? ${e.title}${when ? `, ${when}` : ''}${e.venue ? `, ${e.venue.name}` : ''}. Dis-moi si tu viens : ${url}`
}

const inviteUrl = (token: string) => absoluteUrl(`/on-y-va/${token}`)

async function repliesOf(ids: string[]): Promise<Map<string, InviteReply[]>> {
  const out = new Map<string, InviteReply[]>()
  if (!ids.length) return out
  const rows = await db
    .select({ inviteId: eventInviteReplies.inviteId, name: eventInviteReplies.name, answer: eventInviteReplies.answer })
    .from(eventInviteReplies)
    .where(inArray(eventInviteReplies.inviteId, ids))
    .orderBy(asc(eventInviteReplies.createdAt))
    .limit(2000)
  for (const r of rows) out.set(r.inviteId, [...(out.get(r.inviteId) ?? []), { name: r.name, answer: r.answer as InviteAnswer }])
  return out
}

export async function createInvite(host: LinkHost, event: CardEvent, name: string | null): Promise<InviteResponse> {
  const hostName = await hostNameOf(host, name)
  const [row] = await db
    .insert(eventInvites)
    .values({ token: randomBytes(12).toString('base64url'), eventId: event.id, userId: host.userId ?? null, deviceKey: host.device ?? null, hostName })
    // Le même lien si on redemande : les réponses déjà reçues restent.
    .onConflictDoUpdate({ target: [host.userId ? eventInvites.userId : eventInvites.deviceKey, eventInvites.eventId], set: name && host.userId ? { hostName: name } : { hostName: sql`${eventInvites.hostName}` } })
    .returning()
  const replies = (await repliesOf([row.id])).get(row.id) ?? []
  const url = inviteUrl(row.token)
  return { token: row.token, url, message: inviteMessage(event, url), hostName: row.hostName, replies }
}

export async function listInvites(userId: string): Promise<InvitesResponse> {
  const rows = await db
    .select({ id: eventInvites.id, token: eventInvites.token, eventId: eventInvites.eventId, hostName: eventInvites.hostName })
    .from(eventInvites)
    .innerJoin(events, eq(events.id, eventInvites.eventId))
    .where(and(eq(eventInvites.userId, userId), sql`${effectiveEndSql} >= now()`))
    .orderBy(asc(events.startDate))
    .limit(50)
  const [cards, replies] = await Promise.all([getCardsByIds(rows.map((r) => r.eventId)), repliesOf(rows.map((r) => r.id))])
  const byId = new Map(cards.map((c) => [c.id, c]))
  return {
    invites: rows.flatMap((r) => {
      const event = byId.get(r.eventId)
      if (!event) return []
      const url = inviteUrl(r.token)
      return [{ token: r.token, url, message: inviteMessage(event, url), hostName: r.hostName, replies: replies.get(r.id) ?? [], event }]
    }),
  }
}

export async function getInvite(token: string) {
  if (!isInviteToken(token)) return null
  const [row] = await db.select().from(eventInvites).where(eq(eventInvites.token, token)).limit(1)
  if (!row) return null
  const [[event], replies] = await Promise.all([getCardsByIds([row.eventId]), repliesOf([row.id])])
  return event ? { id: row.id, hostName: row.hostName, event, replies: replies.get(row.id) ?? [] } : null
}

export type ReplyResult = 'ok' | 'full'

export async function replyToInvite(inviteId: string, r: { key: string; name: string; answer: InviteAnswer }): Promise<ReplyResult> {
  return db.transaction(async (tx) => {
    // Une réponse à la fois par invitation : le plafond tient même en rafale.
    await tx.execute(sql`select id from event_invites where id = ${inviteId} for update`)
    const [{ n, mine }] = await tx
      .select({ n: sql<number>`count(*)::int`, mine: sql<number>`count(*) filter (where ${eventInviteReplies.replyKey} = ${r.key})::int` })
      .from(eventInviteReplies)
      .where(eq(eventInviteReplies.inviteId, inviteId))
    if (!Number(mine) && Number(n) >= MAX_REPLIES) return 'full'
    await tx
      .insert(eventInviteReplies)
      .values({ inviteId, replyKey: r.key, name: r.name, answer: r.answer })
      .onConflictDoUpdate({ target: [eventInviteReplies.inviteId, eventInviteReplies.replyKey], set: { name: r.name, answer: r.answer, updatedAt: new Date() } })
    return 'ok'
  })
}

/** Les prénoms ne sont pas gardés : tout part 30 jours après la sortie. */
export async function purgeOldInvites(): Promise<number> {
  const rows = await db
    .delete(eventInvites)
    .where(sql`${eventInvites.eventId} in (select ${events.id} from ${events} where ${effectiveEndSql} < now() - interval '30 days')`)
    .returning({ id: eventInvites.id })
  return rows.length
}
