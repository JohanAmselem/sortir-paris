/**
 * Lieux et artistes de la lettre : lecture, ajout, retrait et nouvelles dates (base de données). Un membre garde une seule liste, user_follows :
 * ce qu'il suit déjà sert aussi à la lettre. Sans compte, la liste vit sur la ligne de l'abonné.
 */
import 'server-only'
import { and, arrayContains, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { categories, db, eventArtists, events, newsletterSubscribers, userFollows, venues, withStatementTimeout } from '@sortir/db'
import { indexFollows, keysInTitle } from '@/lib/alerts-collect'
import { artistKey, isValidArtistKey } from '@/lib/artists'
import { cardColumns, proposable, startSql, STATEMENT_TIMEOUT_MS, toCard } from '@/lib/events/query'
import { createFollow } from '@/lib/follow-server'
import { MUSIC_CATEGORIES } from '@/lib/tastes'
import { followId, MAX_LETTER_FOLLOWS, MAX_LOOKBACK_DAYS, writtenAsName, type LetterFollow, type NewDates } from './followed'
import { asArtist, chunks, cleanArtists, resolveVenues } from './lists'
import type { Subscriber } from './store'

const MAX_ROWS = 5000
const iso = (d: Date) => d.toISOString()

async function memberFollows(userIds: string[]): Promise<Map<string, LetterFollow[]>> {
  const out = new Map<string, LetterFollow[]>()
  for (const part of chunks(userIds)) {
    const rows = await db.select().from(userFollows).where(inArray(userFollows.userId, part)).orderBy(sql`${userFollows.createdAt} desc`, userFollows.id)
    for (const r of rows) {
      const id = r.kind === 'venue' ? r.venueId : artistKey(r.term ?? '')
      if (!id) continue
      // « Vu » par défaut à la création : seul un vrai « Marquer comme vu » compte.
      const seenAt = r.lastSeenAt > r.createdAt ? iso(r.lastSeenAt) : null
      out.set(r.userId, [...(out.get(r.userId) ?? []), { kind: r.kind, id, label: r.label, seenAt }])
    }
  }
  return out
}

/** Ce que chaque abonné suit, par numéro d'abonné. */
export async function followsOf(subs: Array<Pick<Subscriber, 'id' | 'userId' | 'venueIds' | 'artists'>>): Promise<Map<string, LetterFollow[]>> {
  const [members, known] = await Promise.all([
    memberFollows(subs.flatMap((s) => (s.userId ? [s.userId] : []))),
    resolveVenues(subs.flatMap((s) => (s.userId ? [] : s.venueIds))),
  ])
  const venue = new Map(known.map((v) => [v.id, v]))
  return new Map(
    subs.map((s) => [
      s.id,
      s.userId ? (members.get(s.userId) ?? []) : [...s.venueIds.flatMap((id) => venue.get(id) ?? []), ...s.artists.map(asArtist)],
    ])
  )
}

export type FollowTarget = { kind: 'venue'; id: string } | { kind: 'artist'; name: string }
export type ChangeResult = { ok: true; follow: LetterFollow } | { ok: false; error: string }

/** Ajoute un lieu ou un artiste depuis le lien de la lettre. */
export async function addFollow(sub: Subscriber, target: FollowTarget): Promise<ChangeResult> {
  const [follow] = target.kind === 'venue' ? await resolveVenues([target.id]) : cleanArtists([target.name]).map(asArtist)
  if (!follow) return { ok: false, error: target.kind === 'venue' ? 'Lieu introuvable.' : 'Ce nom est trop court pour être suivi.' }
  if (sub.userId) {
    const r = await createFollow(
      { id: sub.userId, email: sub.email, user_metadata: {} },
      follow.kind === 'venue' ? { kind: 'venue', venueId: follow.id } : { kind: 'artist', term: follow.id, label: follow.label }
    )
    return r.ok ? { ok: true, follow } : { ok: false, error: r.error }
  }
  const column = follow.kind === 'venue' ? newsletterSubscribers.venueIds : newsletterSubscribers.artists
  if (follow.kind === 'artist' && sub.artists.some((a) => artistKey(a) === follow.id)) return { ok: true, follow }
  const value = follow.kind === 'venue' ? sql`${follow.id}::uuid` : sql`${follow.label}::text`
  const updated = await db
    .update(newsletterSubscribers)
    .set(follow.kind === 'venue' ? { venueIds: sql`array_append(array_remove(${column}, ${value}), ${value})` } : { artists: sql`array_append(array_remove(${column}, ${value}), ${value})` })
    .where(and(eq(newsletterSubscribers.id, sub.id), or(sql`cardinality(${column}) < ${MAX_LETTER_FOLLOWS}`, arrayContains(column, sql`array[${value}]`))))
    .returning({ id: newsletterSubscribers.id })
  return updated.length ? { ok: true, follow } : { ok: false, error: `Tu en suis déjà ${MAX_LETTER_FOLLOWS} : retires-en un d’abord.` }
}

/** Retire un lieu ou un artiste ; ne rien trouver n'est pas une erreur. */
export async function removeFollow(sub: Subscriber, target: { kind: LetterFollow['kind']; id: string }): Promise<void> {
  if (sub.userId) {
    const rows = await db.select().from(userFollows).where(and(eq(userFollows.userId, sub.userId), eq(userFollows.kind, target.kind)))
    const ids = rows.filter((r) => (target.kind === 'venue' ? r.venueId === target.id : artistKey(r.term ?? '') === target.id)).map((r) => r.id)
    if (ids.length) await db.delete(userFollows).where(inArray(userFollows.id, ids))
    return
  }
  const mine = eq(newsletterSubscribers.id, sub.id)
  if (target.kind === 'artist') await db.update(newsletterSubscribers).set({ artists: sub.artists.filter((a) => artistKey(a) !== target.id) }).where(mine)
  else {
    // La liste peut garder l'ancien numéro d'un lieu réuni depuis à un autre.
    const same = (await db.execute(sql`select id from venues where id = ${target.id}::uuid or canonical_venue_id = ${target.id}::uuid`)) as unknown as Array<{ id: string }>
    const gone = new Set([target.id, ...same.map((r) => r.id)])
    await db.update(newsletterSubscribers).set({ venueIds: sub.venueIds.filter((id) => !gone.has(id)) }).where(mine)
  }
}

// ── Nouvelles dates ─────────────────────────────────────────────────────────

/**
 * Les dates entrées au catalogue depuis cinq semaines pour tout ce que suivent ces abonnés, en trois lectures.
 * Artistes : la règle des alertes, en mots entiers (« Air » ne trouve pas « Affaires »), et un nom d'un seul mot doit être écrit comme un nom.
 */
export async function loadNewDates(follows: LetterFollow[], now: Date): Promise<NewDates> {
  const out: NewDates = new Map()
  const since = new Date(now.getTime() - MAX_LOOKBACK_DAYS * 86400_000)
  const select = { ...cardColumns, startDate: startSql(now), addedAt: events.createdAt }
  const add = (id: string, r: Parameters<typeof toCard>[0] & { addedAt: Date }) => {
    out.set(id, [...(out.get(id) ?? []), { event: toCard(r), addedAt: iso(r.addedAt) }])
  }
  const recent = and(proposable(now), gte(events.createdAt, since))

  for (const part of chunks([...new Set(follows.filter((f) => f.kind === 'venue').map((f) => f.id))])) {
    const target = sql<string>`coalesce(${venues.canonicalVenueId}, ${venues.id})`
    const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
      tx
        .select({ ...select, target })
        .from(events)
        .innerJoin(venues, eq(events.venueId, venues.id))
        .leftJoin(categories, eq(events.categoryId, categories.id))
        .where(and(recent, or(inArray(venues.id, part), inArray(venues.canonicalVenueId, part))))
        .orderBy(events.startDate, events.id)
        .limit(MAX_ROWS)
    )
    for (const r of rows) add(followId({ kind: 'venue', id: r.target }), r)
  }

  const keys = [...new Set(follows.filter((f) => f.kind === 'artist').map((f) => f.id))].filter(isValidArtistKey)
  if (!keys.length) return out
  for (const part of chunks(keys)) {
    const rows = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
      tx
        .select({ ...select, target: eventArtists.artistKey })
        .from(eventArtists)
        .innerJoin(events, eq(events.id, eventArtists.eventId))
        .leftJoin(venues, eq(events.venueId, venues.id))
        .leftJoin(categories, eq(events.categoryId, categories.id))
        .where(and(recent, inArray(eventArtists.artistKey, part)))
        .orderBy(events.startDate, events.id)
        .limit(MAX_ROWS)
    )
    for (const r of rows) add(followId({ kind: 'artist', id: r.target }), r)
  }
  // Un concert dont la source ne donne pas l'artiste : son nom, en mots entiers, dans le titre.
  const index = indexFollows(keys.map((term) => ({ userId: '', term, label: term, createdAt: '' })))
  const untold = await withStatementTimeout(STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({ ...select, fullTitle: events.title })
      .from(events)
      .innerJoin(categories, eq(events.categoryId, categories.id))
      .leftJoin(venues, eq(events.venueId, venues.id))
      .where(and(recent, inArray(categories.slug, MUSIC_CATEGORIES), isNull(sql`(select ea.event_id from event_artists ea where ea.event_id = ${events.id} limit 1)`)))
      .orderBy(events.startDate, events.id)
      .limit(MAX_ROWS)
  )
  for (const r of untold) for (const key of keysInTitle(r.fullTitle, index)) if (writtenAsName(r.fullTitle, key)) add(followId({ kind: 'artist', id: key }), r)
  return out
}
