import { describe, expect, it } from 'vitest'
import { comebackView, soleArtist } from './comeback'
import { atVenue, sourceSeen } from './ticket'

const NOW = new Date('2026-12-28T17:45:00Z')
const plain = (s: string) => s.replace(/\u00a0/g, ' ')

describe('une sortie passée mène à la prochaine date (FIC-009)', () => {
  it('dit quand, où, sans deviner « il » ou « elle »', () => {
    const v = comebackView('2026-12-21T19:00:00Z', { slug: 'x', startDate: '2027-03-19T19:00:00Z', timeKnown: true, venueName: 'Café de la Danse' }, NOW)
    expect(plain(v.lead)).toBe('C’était le 21 décembre.')
    expect(plain(v.rest)).toMatch(/^De retour vendredi 19 mars( 2027)? à 20 h, au Café de la Danse\.$/)
  })
  it('seulement quand l’artiste est identifié', () => {
    expect(soleArtist('Alain Chamfort', [])).toEqual({ key: 'alain chamfort', linked: false })
    expect(soleArtist('Carmen', [])).toBeNull()
    expect(soleArtist('Festival X', [{ key: 'a b' }, { key: 'c d' }])).toBeNull()
    expect(soleArtist('A B en concert', [{ key: 'a b' }])).toEqual({ key: 'a b', linked: true })
  })
  it('l’article du lieu, ou rien', () => {
    expect(atVenue('La Cigale')).toBe('à la Cigale')
    expect(atVenue('L’Olympia')).toBe('à l’Olympia')
    expect(atVenue('Le Trianon')).toBe('au Trianon')
    expect(atVenue('Accor Arena')).toBeNull()
  })
  it('« vu » porte la date de lecture (FIC-003)', () => {
    expect(plain(sourceSeen('2026-12-28T06:00:00Z', NOW)!)).toBe('Vu le 28 décembre sur')
    expect(sourceSeen(null, NOW)).toBeNull()
  })
})
