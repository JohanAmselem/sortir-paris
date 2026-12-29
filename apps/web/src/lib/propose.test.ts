import { describe, expect, it } from 'vitest'
import { proposeItem } from './propose'

const NOW = new Date('2026-12-28T17:45:00Z')
const base = { id: 'a', title: 'Aby', startDate: '2026-12-28T20:15:00Z', endDate: null, timeKnown: true, priceMin: 1095, priceMax: 2200, priceStatus: 'paid' as const, isFree: false, venue: { name: 'Le Point Virgule' } }
const plain = (s: string | null) => s?.replace(/\u00a0/g, ' ')

describe('« Proposer à des amis » (PAR-003)', () => {
  it('ce soir : l’heure, le lieu, le prix ; pas de date en trop', () => {
    const i = proposeItem(base, NOW)
    expect(plain(i.time)).toBe('21 h 15')
    expect(plain(i.line)).toBe('Le Point Virgule · dès 10,95 €')
  })
  it('un autre jour : la date est écrite', () => {
    expect(plain(proposeItem({ ...base, startDate: '2027-01-14T19:30:00Z' }, NOW).line)).toMatch(/^jeudi 14 janvier.* · Le Point Virgule/i)
  })
  it('heure ou prix inconnus : rien d’inventé', () => {
    const i = proposeItem({ ...base, timeKnown: false, priceStatus: 'unknown', priceMin: 0, venue: null }, NOW)
    expect(i.time).toBeNull()
    expect(i.line).toBe('')
  })
})
