/** « Pour toi » : les sorties de la semaine selon les goûts (site et appli). */
import 'server-only'
import { pickWidening, poolKeys } from '@/lib/letter/compose'
import { loadPool } from '@/lib/letter/pools'
import { hasTastes, type Tastes } from '@/lib/tastes'
import type { ForYouResponse } from '@/lib/api-v2/contract'

export async function getForYou(tastes: Tastes, limit = 10): Promise<ForYouResponse> {
  if (!hasTastes(tastes)) return { personalized: false, events: [] }
  const keys = poolKeys(tastes)
  const pool = await loadPool(keys, { when: 'week', withImage: true, sort: 'relevance', limit: 60 })
  if (pool.failed.length === keys.length) throw new Error('for-you: every pool failed')
  const { events } = pickWidening(pool, keys, tastes, 4, { max: limit, taken: new Set(), withImage: true, perCategory: 4 })
  return { personalized: true, events }
}
