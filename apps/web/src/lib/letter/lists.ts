/**
 * Les listes de lieux et d'artistes, à part de follows.ts : store.ts s'en sert, et follows.ts dépend de store.ts
 * par les alertes. Réunis, les fichiers s'importeraient en boucle.
 */
import 'server-only'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db, newsletterSubscribers, userFollows, venues } from '@sortir/db'
import { artistDisplayName, artistKey, isValidArtistKey } from '@/lib/artists'
import { MAX_FOLLOWS } from '@/lib/follows'
import { MAX_LETTER_FOLLOWS, type LetterFollow } from './followed'

const CHUNK = 500
export function* chunks<T>(list: T[]): Generator<T[]> {
  for (let i = 0; i < list.length; i += CHUNK) yield list.slice(i, i + CHUNK)
}

/** Les vrais lieux derrière ces numéros, réunis quand deux fiches parlent du même ; un numéro inconnu disparaît. */
export async function resolveVenues(ids: string[]): Promise<LetterFollow[]> {
  const asked = [...new Set(ids)]
  if (!asked.length) return []
  const out = new Map<string, LetterFollow>()
  const byAsked = new Map<string, LetterFollow>()
  for (const part of chunks(asked)) {
    const rows = (await db.execute(sql`
      select v.id as asked, c.id, c.name from venues v join venues c on c.id = coalesce(v.canonical_venue_id, v.id)
      where v.id in ${part}`)) as unknown as Array<{ asked: string; id: string; name: string }>
    for (const r of rows) byAsked.set(r.asked, { kind: 'venue', id: r.id, label: r.name })
  }
  for (const id of asked) {
    const v = byAsked.get(id)
    if (v && !out.has(v.id)) out.set(v.id, v)
  }
  return [...out.values()]
}

/** Six salles que tout le monde connaît, pour commencer sans rien taper ; aucune si la lecture rate. */
const KNOWN_SLUGS = ['philharmonie-de-paris', 'la-cigale', 'l-olympia', 'bataclan', 'duc-des-lombards', 'palais-de-tokyo']
export async function knownVenues(): Promise<LetterFollow[]> {
  try {
    const rows = await db.select({ id: venues.id, label: venues.name, slug: venues.slug }).from(venues).where(and(inArray(venues.slug, KNOWN_SLUGS), isNull(venues.canonicalVenueId)))
    return KNOWN_SLUGS.flatMap((slug) => {
      const v = rows.find((r) => r.slug === slug)
      return v ? [{ kind: 'venue' as const, id: v.id, label: v.label.replace(/'/g, '’') }] : []
    })
  } catch (err) {
    console.error('[letter] known venues failed', err)
    return []
  }
}

/** Des noms d'artistes tels qu'on les écrit, sans doublon ni nom illisible. */
export function cleanArtists(names: string[], max = MAX_LETTER_FOLLOWS): string[] {
  const out = new Map<string, string>()
  for (const n of names) {
    const name = artistDisplayName(n)
    const key = artistKey(name)
    if (isValidArtistKey(key) && !out.has(key)) out.set(key, name)
  }
  return [...out.values()].slice(0, max)
}
export const asArtist = (name: string): LetterFollow => ({ kind: 'artist', id: artistKey(name), label: name })

/**
 * Un abonné a maintenant un compte : ses lieux et ses artistes rejoignent sa liste, la seule.
 * Jamais avant la confirmation : n'importe qui peut écrire l'adresse d'un autre dans le formulaire public.
 */
export async function adoptFollows(sub: typeof newsletterSubscribers.$inferSelect, userId: string): Promise<void> {
  if (!sub.confirmed || (!sub.venueIds.length && !sub.artists.length)) return
  const wanted = [...(await resolveVenues(sub.venueIds)), ...sub.artists.map(asArtist)]
  await db.transaction(async (tx) => {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(userFollows).where(eq(userFollows.userId, userId))
    const room = wanted.slice(0, Math.max(0, MAX_FOLLOWS - n))
    if (room.length) {
      await tx
        .insert(userFollows)
        .values(room.map((f) => ({ userId, kind: f.kind, venueId: f.kind === 'venue' ? f.id : null, term: f.kind === 'artist' ? f.id : null, label: f.label.slice(0, 160) })))
        .onConflictDoNothing()
    }
    await tx.update(newsletterSubscribers).set({ venueIds: [], artists: [] }).where(eq(newsletterSubscribers.id, sub.id))
  })
}
