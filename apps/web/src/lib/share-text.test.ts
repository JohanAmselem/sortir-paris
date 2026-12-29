import { describe, expect, it } from 'vitest'
import { eventShareText, lastingWhen } from './share-text'

const NOW = new Date('2026-12-28T17:45:00Z')
const concert = { title: 'Ilyes Djadel', startDate: '2026-12-28T19:00:00Z', endDate: null, timeKnown: true, priceMin: 3000, priceMax: 5500, priceStatus: 'paid' as const, venue: { name: 'La Cigale', arrondissement: '18e', city: null } }

describe('texte partagé', () => {
  it('trois lignes : titre, date complète, lieu et prix', () => {
    expect(eventShareText(concert, NOW).replace(/\u00a0/g, ' ')).toBe('Ilyes Djadel\nLundi 28 décembre, 20 h\nLa Cigale, 18e · dès 30 €')
  })
  it('ne dit que ce qui est connu', () => {
    expect(eventShareText({ ...concert, priceMin: 0, priceMax: 0, priceStatus: 'unknown', timeKnown: false, venue: null }, NOW)).toBe('Ilyes Djadel\nLundi 28 décembre')
    expect(eventShareText({ ...concert, priceStatus: 'free', priceMin: 0, priceMax: 0 }, NOW)).toMatch(/18e · gratuit$/)
  })
  it('la date reste vraie le lendemain', () => {
    const next = new Date('2026-12-29T09:00:00Z')
    expect(lastingWhen(concert, NOW)).toBe(lastingWhen(concert, next))
    expect(lastingWhen(concert, NOW).replace(/\u00a0/g, ' ')).toBe('Lundi 28 décembre · 20 h')
    expect(lastingWhen({ startDate: '2026-11-01T19:00:00Z', endDate: '2027-04-25T19:00:00Z' }, NOW)).toBe('Jusqu’au dimanche 25 avril 2027')
  })
})
