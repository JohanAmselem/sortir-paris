import 'server-only'
import { sql } from 'drizzle-orm'
import { db, withStatementTimeout } from '@sortir/db'
import { shortName, type Member } from './liste'

/** Les plus récents seulement, au-delà : la page le dit. */
export const MAX_MEMBERS = 2000

interface Row { id: string; name: string | null; email: string; joined: Date | string; seen: Date | string | null; saved: number; follows: number; letter: boolean }
const iso = (d: Date | string) => new Date(d).toISOString()

/** Tous les membres, les derniers inscrits d'abord. Aucune écriture, aucun cache. */
export async function loadMembers(): Promise<{ total: number; members: Member[] }> {
  return withStatementTimeout(10_000, async (tx) => {
    const [{ total }] = (await tx.execute(sql`select count(*)::int as total from users`)) as unknown as [{ total: number }]
    const rows = (await tx.execute(sql`
      select u.id, u.name, u.email, u.created_at as joined,
        (select max(v.viewed_at) from user_views v where v.user_id = u.id) as seen,
        (select count(*)::int from user_saves s where s.user_id = u.id) as saved,
        (select count(*)::int from user_follows f where f.user_id = u.id) as follows,
        exists (select 1 from newsletter_subscribers n where lower(n.email) = lower(u.email) and n.confirmed and not n.unsubscribed) as letter
      from users u order by u.created_at desc, u.id limit ${MAX_MEMBERS}`)) as unknown as Row[]
    return {
      total,
      members: rows.map((r) => ({
        id: r.id, name: shortName(r.name, r.email), email: r.email, joinedAt: iso(r.joined), seenAt: r.seen ? iso(r.seen) : null,
        saved: r.saved, follows: r.follows, letter: r.letter,
      })),
    }
  })
}
