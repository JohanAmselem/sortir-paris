/** « On y va ? » à plusieurs choix : 2 ou 3 sorties dans un lien, des réponses sans compte. */
import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { db, eventPollOptions, eventPollReplies, eventPolls, events } from '@sortir/db'
import { effectiveEndSql } from '@/lib/events/query'
import { MAX_REPLIES, hostNameOf, inviteMessage, isInviteToken, type LinkHost, type ReplyResult } from '@/lib/invites'
import { getCardsByIds } from '@/lib/member/member'
import { formatLongDay, formatTime, isLongRun } from '@/lib/paris-time'
import { absoluteUrl } from '@/lib/site'
import type { CardEvent } from '@/lib/events/types'
import type { InviteAnswer, PollReply, PollResponse } from '@/lib/api-v2/contract'

/** La sortie, à la séance proposée : une date précise plutôt que toute la période. */
export function atSession(card: CardEvent, at: Date | null, minutes: number | null): CardEvent {
  if (!at) return card
  return { ...card, startDate: at.toISOString(), endDate: minutes ? new Date(at.getTime() + minutes * 60_000).toISOString() : null, timeKnown: true }
}

export function pollMessage(list: CardEvent[], url: string, now = new Date()): string {
  if (list.length === 1) return inviteMessage(list[0], url, now)
  const lines = list.map((e, i) => {
    const start = new Date(e.startDate)
    const when = isLongRun(e) ? null : `${formatLongDay(start, now)}${e.timeKnown ? ` à ${formatTime(start)}` : ''}`
    return `${i + 1}. ${[e.title, when, e.venue?.name].filter(Boolean).join(', ')}`
  })
  return `On y va ? Dis-moi ce qui te va :\n${lines.join('\n')}\n${url}`
}

type PollRow = { id: string; token: string; hostName: string }

/** Les sorties (dans l'ordre proposé) et les réponses de plusieurs liens, en trois lectures. */
async function fill(rows: PollRow[]): Promise<PollResponse[]> {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)
  const [options, replies] = await Promise.all([
    db
      .select({ pollId: eventPollOptions.pollId, eventId: eventPollOptions.eventId, sessionAt: eventPollOptions.sessionAt, minutes: events.sessionMinutes })
      .from(eventPollOptions)
      .innerJoin(events, eq(events.id, eventPollOptions.eventId))
      .where(inArray(eventPollOptions.pollId, ids))
      .orderBy(asc(eventPollOptions.position)),
    db
      .select({ pollId: eventPollReplies.pollId, name: eventPollReplies.name, answers: eventPollReplies.answers })
      .from(eventPollReplies)
      .where(inArray(eventPollReplies.pollId, ids))
      .orderBy(asc(eventPollReplies.createdAt))
      .limit(3000),
  ])
  const cards = new Map((await getCardsByIds([...new Set(options.map((o) => o.eventId))])).map((c) => [c.id, c]))
  return rows.map((r) => {
    const list = options.flatMap((o) => (o.pollId === r.id && cards.has(o.eventId) ? [atSession(cards.get(o.eventId)!, o.sessionAt, o.minutes)] : []))
    const url = absoluteUrl(`/on-y-va/${r.token}`)
    return {
      token: r.token,
      url,
      message: pollMessage(list, url),
      hostName: r.hostName,
      events: list,
      replies: replies.filter((x) => x.pollId === r.id).map((x): PollReply => ({ name: x.name, answers: x.answers })),
    }
  })
}

/** Les séances demandées, seulement si la source les a vraiment annoncées. */
async function knownSessions(list: CardEvent[], dates: Record<string, string>): Promise<Map<string, Date>> {
  const asked = list.filter((e) => dates[e.id])
  if (!asked.length) return new Map()
  const rows = await db.select({ id: events.id, sessions: events.sessions }).from(events).where(inArray(events.id, asked.map((e) => e.id)))
  return new Map(
    rows.flatMap((r) => {
      const at = new Date(dates[r.id])
      return (r.sessions ?? []).some((s) => new Date(s).getTime() === at.getTime()) ? [[r.id, at] as const] : []
    })
  )
}

export async function createPoll(host: LinkHost, list: CardEvent[], name: string | null, dates: Record<string, string> = {}): Promise<PollResponse> {
  const sessions = await knownSessions(list, dates)
  const hostName = await hostNameOf(host, name)
  const eventsKey = list
    // Un autre soir, c'est une autre question : un autre lien.
    .map((e) => (sessions.has(e.id) ? `${e.id}@${Math.round(sessions.get(e.id)!.getTime() / 60_000)}` : e.id))
    .sort()
    .join(',')
  const row = await db.transaction(async (tx) => {
    const [poll] = await tx
      .insert(eventPolls)
      .values({ token: randomBytes(12).toString('base64url'), userId: host.userId ?? null, deviceKey: host.device ?? null, hostName, eventsKey })
      // Le même lien si on redemande les mêmes sorties : les réponses déjà reçues restent.
      .onConflictDoUpdate({ target: [host.userId ? eventPolls.userId : eventPolls.deviceKey, eventPolls.eventsKey], set: name && host.userId ? { hostName: name } : { hostName: sql`${eventPolls.hostName}` } })
      .returning({ id: eventPolls.id, token: eventPolls.token, hostName: eventPolls.hostName })
    await tx
      .insert(eventPollOptions)
      .values(list.map((e, position) => ({ pollId: poll.id, eventId: e.id, position, sessionAt: sessions.get(e.id) ?? null })))
      .onConflictDoNothing()
    return poll
  })
  return (await fill([row]))[0]
}

/** Mes liens à plusieurs choix dont une sortie au moins est à venir. */
export async function listPolls(userId: string): Promise<PollResponse[]> {
  const rows = await db
    .select({ id: eventPolls.id, token: eventPolls.token, hostName: eventPolls.hostName })
    .from(eventPolls)
    .where(
      and(
        eq(eventPolls.userId, userId),
        sql`exists (select 1 from ${eventPollOptions} join ${events} on ${events.id} = ${eventPollOptions.eventId}
          where ${eventPollOptions.pollId} = ${eventPolls.id} and coalesce(${eventPollOptions.sessionAt} + interval '3 hours', ${effectiveEndSql}) >= now())`
      )
    )
    .orderBy(sql`${eventPolls.createdAt} desc`)
    .limit(20)
  return fill(rows)
}

export async function getPoll(token: string): Promise<(PollResponse & { id: string }) | null> {
  if (!isInviteToken(token)) return null
  const [row] = await db.select({ id: eventPolls.id, token: eventPolls.token, hostName: eventPolls.hostName }).from(eventPolls).where(eq(eventPolls.token, token)).limit(1)
  if (!row) return null
  const [poll] = await fill([row])
  return poll.events.length ? { ...poll, id: row.id } : null
}

export async function replyToPoll(pollId: string, r: { key: string; name: string; answers: Record<string, InviteAnswer> }): Promise<ReplyResult> {
  return db.transaction(async (tx) => {
    // Une réponse à la fois par lien : le plafond tient même en rafale.
    await tx.execute(sql`select id from event_polls where id = ${pollId} for update`)
    const [{ n, mine }] = await tx
      .select({ n: sql<number>`count(*)::int`, mine: sql<number>`count(*) filter (where ${eventPollReplies.replyKey} = ${r.key})::int` })
      .from(eventPollReplies)
      .where(eq(eventPollReplies.pollId, pollId))
    if (!Number(mine) && Number(n) >= MAX_REPLIES) return 'full'
    await tx
      .insert(eventPollReplies)
      .values({ pollId, replyKey: r.key, name: r.name, answers: r.answers })
      .onConflictDoUpdate({ target: [eventPollReplies.pollId, eventPollReplies.replyKey], set: { name: r.name, answers: r.answers, updatedAt: new Date() } })
    return 'ok'
  })
}

/** Les prénoms ne sont pas gardés : tout part 30 jours après la dernière sortie proposée. */
export async function purgeOldPolls(): Promise<number> {
  const rows = await db
    .delete(eventPolls)
    .where(
      sql`${eventPolls.createdAt} < now() - interval '1 day' and not exists (select 1 from event_poll_options o join ${events} on ${events.id} = o.event_id
        where o.poll_id = ${eventPolls.id} and coalesce(o.session_at, ${effectiveEndSql}) >= now() - interval '30 days')`
    )
    .returning({ id: eventPolls.id })
  return rows.length
}
