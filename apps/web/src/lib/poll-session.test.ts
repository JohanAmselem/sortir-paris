import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@sortir/db', () => ({ db: {}, events: {}, eventPolls: {}, eventPollOptions: {}, eventPollReplies: {}, eventInvites: {}, eventInviteReplies: {}, users: {} }))
vi.mock('@/lib/events/query', () => ({ effectiveEndSql: '' }))
vi.mock('@/lib/member/member', () => ({ getCardsByIds: async () => [] }))
import { atSession, pollMessage } from './polls'
import type { CardEvent } from './events/types'

const NOW = new Date('2026-12-28T17:45:00Z')
const play = { id: 'a', title: 'Le Rôti', startDate: '2026-09-01T18:00:00Z', endDate: '2027-03-31T18:00:00Z', timeKnown: false, venue: { name: 'Comédie Saint-Martin' } } as CardEvent

describe('un lien dit toujours quel soir (PAR-003)', () => {
  it('la séance choisie remplace la période, avec sa vraie fin', () => {
    const e = atSession(play, new Date('2026-12-28T20:00:00Z'), 80)
    expect(e.startDate).toBe('2026-12-28T20:00:00.000Z')
    expect(e.endDate).toBe('2026-12-28T21:20:00.000Z')
    expect(pollMessage([e, e], 'https://x/y', NOW)).toMatch(/1\. Le Rôti, lundi 28 décembre à 21\s?h, Comédie Saint-Martin/)
  })
  it('durée inconnue : pas de fin inventée ; sans séance, rien ne change', () => {
    expect(atSession(play, new Date('2026-12-28T20:00:00Z'), null).endDate).toBeNull()
    expect(atSession(play, null, 80)).toBe(play)
  })
  it('une seule sortie : une phrase, pas une liste', () => {
    expect(pollMessage([atSession(play, new Date('2026-12-28T20:00:00Z'), 80)], 'https://x/y', NOW)).toMatch(/^On y va \? Le Rôti, lundi 28 décembre à 21\s?h, Comédie Saint-Martin\. Dis-moi si tu viens : https/)
  })
})
