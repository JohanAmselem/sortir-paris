import { describe, expect, it } from 'vitest'
import { freshTicket, nextOpenDate, schemaAvailability, soldOutSeen, ofVenue } from './ticket'

const NOW = new Date('2026-12-28T17:45:00Z')
const seen = (seenAt: string | null, source: string | null = 'venue_lacigale') => ({ state: 'sold_out' as const, seenAt, source })

describe('état du billet : ce que dit la billetterie, et seulement ça', () => {
  it('oublie un « complet » trop vieux ou sans date', () => {
    expect(freshTicket(seen('2026-12-28T14:58:00Z'), null, NOW)).toBe('sold_out')
    expect(freshTicket(seen('2026-12-20T14:58:00Z'), '2026-12-28T06:00:00Z', NOW)).toBe('unknown')
    expect(freshTicket(seen(null), null, NOW)).toBe('unknown')
  })

  it('ne dit « en vente » que si la fiche a été relue récemment', () => {
    const onSale = { state: 'on_sale' as const, seenAt: null, source: null }
    expect(freshTicket(onSale, '2026-12-28T06:00:00Z', NOW)).toBe('on_sale')
    expect(freshTicket(onSale, '2026-12-10T06:00:00Z', NOW)).toBe('unknown')
    expect(freshTicket({ state: 'unknown', seenAt: null, source: null }, '2026-12-28T06:00:00Z', NOW)).toBe('unknown')
  })

  it('dit qui l’a vu, et quand, à l’heure de Paris', () => {
    expect(soldOutSeen(seen('2026-12-28T14:58:00Z'), 'La Cigale', NOW)?.replace(/\u00a0/g, ' ')).toBe('Vu le 28 décembre à 15 h 58 sur le site de La Cigale')
    expect(soldOutSeen(seen('2027-01-01T11:00:00Z', 'dice'), 'La Cigale', new Date('2027-01-02T10:00:00Z'))?.replace(/\u00a0/g, ' ')).toBe('Vu le 1er janvier à 12 h sur DICE')
    expect(soldOutSeen(seen(null), 'La Cigale', NOW)).toBeNull()
  })

  it('ne déclare aux moteurs que ce que la source confirme', () => {
    expect(schemaAvailability('sold_out')).toEqual({ availability: 'https://schema.org/SoldOut' })
    expect(schemaAvailability('on_sale')).toEqual({ availability: 'https://schema.org/InStock' })
    expect(schemaAvailability('unknown')).toEqual({})
  })

  it('propose une autre séance, jamais la même publiée ailleurs ni une séance complète', () => {
    const d = (startDate: string, ticketState: 'sold_out' | 'unknown' = 'unknown') => ({ startDate, ticketState })
    const start = '2026-12-28T19:00:00Z'
    expect(nextOpenDate([d('2026-12-28T19:30:00Z'), d('2027-01-10T19:00:00Z', 'sold_out'), d('2027-01-14T19:30:00Z')], start)?.startDate).toBe('2027-01-14T19:30:00Z')
    expect(nextOpenDate([d(start)], start)).toBeUndefined()
  })
})

describe('« sur le site de… »', () => {
  it('accorde l’article au nom du lieu', () => {
    const cases: Record<string, string> = {
      'La Cigale': 'de La Cigale',
      'L’Olympia': 'de L’Olympia',
      'Le Grand Rex': 'du Grand Rex',
      'Les Étoiles': 'des Étoiles',
      'Palais des Congrès de Paris': 'du Palais des Congrès de Paris',
      'Théâtre de la Ville': 'du Théâtre de la Ville',
      'Accor Arena': 'd’Accor Arena',
      'Salle Pleyel': 'de Salle Pleyel',
    }
    for (const [name, text] of Object.entries(cases)) expect(ofVenue(name)).toBe(text)
  })
})
