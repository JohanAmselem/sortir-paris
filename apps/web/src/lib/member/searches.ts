/** Recherches suivies d'un membre. */
import 'server-only'
import { and, desc, eq, sql } from 'drizzle-orm'
import { db, savedSearches } from '@sortir/db'
import { MAX_SEARCHES } from '@/lib/saved-search'
import type { SavedSearch } from '@/lib/api-v2/contract'

const cols = { id: savedSearches.id, label: savedSearches.label, params: savedSearches.params }

export const listSearches = (userId: string): Promise<SavedSearch[]> =>
  db.select(cols).from(savedSearches).where(eq(savedSearches.userId, userId)).orderBy(desc(savedSearches.createdAt)).limit(MAX_SEARCHES)

/** null : la limite est atteinte. La même recherche redonne la même ligne. */
export async function addSearch(userId: string, s: { params: string; label: string }): Promise<SavedSearch | null> {
  return db.transaction(async (tx) => {
    // Un ajout à la fois par membre : la limite tient même en rafale.
    await tx.execute(sql`select id from users where id = ${userId} for update`)
    const mine = await tx.select(cols).from(savedSearches).where(eq(savedSearches.userId, userId)).limit(MAX_SEARCHES + 1)
    const same = mine.find((x) => x.params === s.params)
    if (same) return same
    if (mine.length >= MAX_SEARCHES) return null
    const [row] = await tx.insert(savedSearches).values({ userId, ...s }).returning(cols)
    return row
  })
}

export async function removeSearch(userId: string, id: string): Promise<boolean> {
  const rows = await db.delete(savedSearches).where(and(eq(savedSearches.userId, userId), eq(savedSearches.id, id))).returning({ id: savedSearches.id })
  return rows.length > 0
}
