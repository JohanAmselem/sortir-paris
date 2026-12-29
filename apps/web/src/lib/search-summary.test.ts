import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { searchSummary } from './search-summary'

const now = new Date('2026-12-28T12:00:00Z')
const base = {
  startDate: '2026-12-28T19:00:00Z', endDate: null, timeKnown: true, sessions: [], daysKnown: true, sessionMinutes: null,
  category: { slug: 'spectacles', name: 'Spectacles' }, venue: { name: 'La Cigale', arrondissement: '18e', city: 'Paris' }, status: 'active',
  isFree: false, priceMin: 3000, priceMax: 5500, priceStatus: 'paid', priceFrom: false, priceGroup: false, priceCondition: null,
} as unknown as Parameters<typeof searchSummary>[0]
const say = (more: object = {}) => searchSummary({ ...base, ...more } as typeof base, now)

describe('résumé Google d’une fiche', () => {
  it('dit la date complète, le lieu et le prix', () => {
    expect(say()).toBe('Lundi 28 décembre à 20 h à La Cigale, Paris 18e. Dès 30 €. Horaires, accès et billetterie sur Paname Club.')
  })
  it('n’invente pas d’article devant un nom qui n’en a pas', () => {
    expect(say({ venue: { name: 'Sunside', arrondissement: '1er', city: 'Paris' } })).toMatch(/^Lundi 28 décembre à 20 h, Sunside, Paris 1er\. /)
  })
  it('reste sous la longueur que Google coupe, sans répéter la ville', () => {
    const long = say({ venue: { name: 'Conservatoire à rayonnement régional de Paris - Ida Rubinstein', arrondissement: '8e', city: 'Paris' }, startDate: '2027-01-29T19:00:00Z', sessions: ['2027-01-29T19:00:00Z', '2027-01-30T19:00:00Z'] })!
    expect(long.length).toBeLessThanOrEqual(160)
    expect(long).toMatch(/Dès 30 €\.$/)
    expect(say({ venue: { name: 'Théâtre Public de Montreuil', arrondissement: null, city: 'Montreuil' } })).toMatch(/au Théâtre Public de Montreuil\. Dès/)
  })
  it('tait ce qui n’est pas connu, plutôt que de l’inventer', () => {
    expect(say({ timeKnown: false, priceStatus: 'unknown', priceMin: 0, priceMax: 0 })).toBe('Lundi 28 décembre à La Cigale, Paris 18e. Horaires, accès et billetterie sur Paname Club.')
  })
  it('donne la prochaine séance et compte les autres jours', () => {
    expect(say({ startDate: '2026-12-20T19:00:00Z', endDate: '2027-01-03T20:00:00Z', sessions: ['2026-12-20T19:00:00Z', '2026-12-30T19:00:00Z', '2027-01-02T19:00:00Z', '2027-01-03T15:00:00Z'] })).toMatch(/^Mercredi 30 décembre à 20 h à La Cigale, Paris 18e\. 2 autres dates\. Dès 30 €\./)
  })
  it('donne la fin d’une expo en cours et l’année quand elle change', () => {
    const expo = { category: { slug: 'expos', name: 'Expos' }, timeKnown: false, startDate: '2026-10-10T08:00:00Z', endDate: '2027-02-14T17:00:00Z', venue: { name: 'Le Grand Palais', arrondissement: '8e', city: 'Paris' }, priceStatus: 'free', isFree: true, priceMin: 0, priceMax: 0 }
    expect(say(expo)).toBe('Jusqu’au dimanche 14 février 2027 au Grand Palais, Paris 8e. Gratuit. Horaires, accès et billetterie sur Paname Club.')
  })
  it('laisse l’ancien résumé à une sortie passée ou annulée', () => {
    expect(say({ startDate: '2026-12-01T19:00:00Z' })).toBeNull()
    expect(say({ status: 'cancelled' })).toBeNull()
  })
})
