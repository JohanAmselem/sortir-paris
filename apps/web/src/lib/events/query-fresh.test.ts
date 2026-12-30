import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventPage } from './types'

// Le cache de Next, en plus simple : il rend ce qu'il garde, quel que soit son âge, et relit derrière.
type Kept = { at: number; page: EventPage }
let kept: Kept | null = null
let refreshed: Promise<unknown> = Promise.resolve()
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: (...a: unknown[]) => Promise<unknown>, key: string[]) =>
    key[0].startsWith('events-query')
      ? async (...a: unknown[]) => {
          if (!kept) return fn(...a)
          if (Date.now() - kept.at > 900_000) refreshed = fn(...a).catch(() => null)
          return kept
        }
      : async () => [],
}))
/** Ce que répond la base : lue combien de fois, et comment. */
let reads = 0
let base: () => Promise<unknown> = async () => ({ rows: [] })
vi.mock('@sortir/db', async () => {
  const ev = await import('../../../../../packages/db/src/schema/events')
  const ve = await import('../../../../../packages/db/src/schema/venues')
  const ca = await import('../../../../../packages/db/src/schema/categories')
  return {
    ...ev,
    ...ve,
    ...ca,
    withStatementTimeout: async () => {
      reads++
      await base()
      return { events: [], total: 115, hasMore: false, nextCursor: null }
    },
  }
})
const { queryEvents, safeQueryEvents } = await import('./query')

const NOW = new Date('2026-12-30T08:00:00Z')
const yesterday = { events: [], total: 7, hasMore: false } as EventPage
const keptSince = (minutes: number) => (kept = { at: NOW.getTime() - minutes * 60_000, page: yesterday })

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  kept = null
  reads = 0
  base = async () => null
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('une liste gardée trop longtemps (TEC-002)', () => {
  it('« Ce soir » ouvert hier soir : le premier visiteur du matin voit ce soir, pas hier', async () => {
    keptSince(690)
    expect((await queryEvents({ when: 'tonight', limit: 30 })).total).toBe(115)
  })

  it('le cache et le visiteur partagent la même lecture : la base n’est lue qu’une fois', async () => {
    keptSince(690)
    await Promise.all([queryEvents({ when: 'tonight', limit: 30 }), queryEvents({ when: 'tonight', limit: 30 })])
    await refreshed
    expect(reads).toBe(1)
  })

  it('gardée depuis moins d’une heure : montrée sans attendre la base', async () => {
    base = () => new Promise(() => {})
    keptSince(10)
    expect((await queryEvents({ when: 'tonight', limit: 30, q: 'dix minutes' })).total).toBe(7)
    expect(reads).toBe(0)
    keptSince(59)
    expect((await queryEvents({ when: 'tonight', limit: 30, q: 'une heure' })).total).toBe(7)
  })

  it('base en panne ou muette : l’ancienne liste plutôt que rien', async () => {
    base = async () => Promise.reject(new Error('panne'))
    keptSince(690)
    expect(await safeQueryEvents({ when: 'tonight', limit: 30, q: 'panne' })).toEqual(yesterday)
    base = () => new Promise(() => {})
    const waiting = safeQueryEvents({ when: 'tonight', limit: 30, q: 'muette' })
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await waiting).toEqual(yesterday)
    // La lecture restée sans réponse n'est pas attendue par le visiteur suivant.
    base = async () => null
    expect((await queryEvents({ when: 'tonight', limit: 30, q: 'muette' })).total).toBe(115)
  })
})
