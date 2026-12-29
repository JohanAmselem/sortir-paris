import { describe, expect, it } from 'vitest'
import { checkWindowOpen, evenings, seenAt, stillVerified, stopReason, verifiedTitle, type EveningCheck } from './verified-tonight'

const paris = (h: string, day = '2026-12-28') => new Date(`${day}T${h}:00+01:00`)
const check = (more: Partial<EveningCheck> = {}): EveningCheck => ({ day: '2026-12-28', eventId: 'a', checkedAt: paris('18:04'), startDate: paris('20:00'), priceMin: 1500, stillRight: null, ...more })
const card = { startDate: paris('20:00').toISOString(), priceMin: 1500, soldOut: false }

describe('trois sorties vérifiées ce soir', () => {
  it('n’accepte une relecture qu’entre 18 h et 18 h 30, heure de Paris', () => {
    expect([paris('17:59'), paris('18:00'), paris('18:29'), paris('18:30')].map(checkWindowOpen)).toEqual([false, true, true, false])
    expect(checkWindowOpen(new Date('2026-07-14T16:10:00Z'))).toBe(true)
  })
  it('sans preuve encore juste, ne montre pas', () => {
    const now = paris('18:40')
    expect(stillVerified(check(), card, now)).toBe(true)
    expect(stillVerified(check({ checkedAt: paris('18:31') }), card, now)).toBe(false)
    expect(stillVerified(check({ day: '2026-12-27', checkedAt: paris('18:04', '2026-12-27') }), card, now)).toBe(false)
    expect(stillVerified(check(), { ...card, priceMin: 1800 }, now)).toBe(false)
    expect(stillVerified(check(), { ...card, startDate: paris('20:30').toISOString() }, now)).toBe(false)
    expect(stillVerified(check(), { ...card, soldOut: true }, now)).toBe(false)
    expect(stillVerified(check({ stillRight: false }), card, now)).toBe(false)
    expect(stillVerified(check(), card, paris('20:00'))).toBe(false)
  })
  it('dit le vrai nombre de sorties et l’heure de lecture', () => {
    expect([1, 2, 3].map(verifiedTitle)).toEqual(['Une sortie vérifiée ce soir', 'Deux sorties vérifiées ce soir', 'Trois sorties vérifiées ce soir'])
    expect(seenAt(paris('18:04'))).toBe('Places vues à 18\u00a0h\u00a004')
  })
  it('arrête l’essai après deux erreurs en sept jours ou plus de vingt minutes un soir', () => {
    const soir = (day: string, from: string, to: string, wrong = false) => [check({ day, checkedAt: paris(from, day) }), check({ day, checkedAt: paris(to, day), stillRight: wrong ? false : true })]
    const calm = evenings([...soir('2026-12-20', '18:02', '18:10', true), ...soir('2026-12-28', '18:04', '18:21', true)])
    expect(calm.map((e) => [e.day, e.shown, e.minutes, e.wrong])).toEqual([['2026-12-28', 2, 17, 1], ['2026-12-20', 2, 8, 1]])
    expect(stopReason(calm, '2026-12-28')).toBeNull()
    expect(stopReason(evenings([...soir('2026-12-24', '18:02', '18:10', true), ...soir('2026-12-28', '18:04', '18:21', true)]), '2026-12-28')).toMatch(/^2 sorties fausses/)
    expect(stopReason(evenings(soir('2026-12-28', '18:01', '18:25')), '2026-12-28')).toMatch(/24 minutes/)
  })
})
