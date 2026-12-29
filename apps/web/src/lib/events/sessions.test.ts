import { describe, expect, it } from 'vitest'
import { eventAction, priceFact } from './action'
import { closedSentence, pauseView, runView, sessionDays, type Dated } from './sessions'
import { cardPrice, formatPrice } from '../format'

const NOW = new Date('2026-12-28T17:45:00Z') // lundi 28 décembre, 18 h 45
/** Calendrier officiel du Théâtre du Gymnase : rien le 1er janvier, ni les lundis et mardis de janvier. */
const FANTOME = [
  '2026-12-28T18:00Z', '2026-12-29T18:00Z', '2026-12-30T18:00Z', '2026-12-31T18:00Z', '2027-01-02T18:00Z', '2027-01-03T13:30Z',
  '2027-01-06T18:00Z', '2027-01-07T18:00Z', '2027-01-08T18:00Z', '2027-01-09T18:00Z', '2027-01-10T13:30Z',
  '2027-01-13T18:00Z', '2027-01-14T18:00Z', '2027-01-15T18:00Z', '2027-01-16T18:00Z', '2027-01-17T13:30Z',
]
const show = (over: Partial<Dated> = {}): Dated => ({
  startDate: '2026-12-28T18:00:00Z', endDate: '2027-01-17T13:30:00Z', timeKnown: true, daysKnown: 'all', sessions: FANTOME, sessionMinutes: null, category: { slug: 'theatre' }, ...over,
})
const txt = (s: string | null | undefined) => s?.replace(/\u00a0/g, ' ')

describe('vrais jours de séance (FIC-002)', () => {
  it('dit la prochaine, la fin et les relâches', () => {
    const v = runView(show(), NOW)!
    expect(txt(v.primary)).toBe('Prochaine : ce soir, 19 h')
    expect(v.secondary).toBe('Jusqu’au 17 janvier. Pas tous les jours.')
    expect(v.closed).toBe('Pas de séance le vendredi 1er janvier, ni les lundis et mardis de janvier.')
    expect(v.days.slice(0, 6).map((d) => `${d.weekday} ${d.day}`)).toEqual(['Lun. 28', 'Mar. 29', 'Mer. 30', 'Jeu. 31', 'Sam. 2', 'Dim. 3'])
    expect(v.days.some((d) => d.key === '2027-01-01')).toBe(false)
    expect(v.days[4].month).toBe('janv.')
  })

  it('une fois la pièce commencée, annonce la suivante', () => {
    expect(txt(runView(show(), new Date('2026-12-28T18:30:00Z'))!.primary)).toBe('Prochaine : demain, 19 h')
  })

  it('sans tous les jours, renvoie à la billetterie et ne propose aucun jour', () => {
    const next = runView(show({ daysKnown: 'next', sessions: FANTOME.slice(0, 1) }), NOW)!
    expect(txt(next.primary)).toBe('Prochaine : ce soir, 19 h')
    expect(next.secondary).toBe('Jusqu’au 17 janvier. Jours de séance à vérifier sur la billetterie.')
    expect(next.days).toEqual([])
    const none = runView(show({ daysKnown: 'unknown', sessions: [] }), NOW)!
    expect(none.primary).toBe('')
    expect(none.secondary).toBe('Jours de séance à vérifier sur la billetterie')
  })

  it('ne touche ni une sortie d’un soir ni un atelier', () => {
    expect(runView(show({ endDate: null, sessions: [] }), NOW)).toBeNull()
    expect(runView(show({ category: { slug: 'ateliers' } }), NOW)).toBeNull()
  })

  it('deux séances le même jour font un seul jour', () => {
    const days = sessionDays(show({ sessions: ['2027-01-02T14:00Z', '2027-01-02T19:00Z', '2027-01-03T14:00Z'] }), NOW)
    expect(days.map((d) => txt(d.hours))).toEqual(['15 h et 20 h', '15 h'])
  })

  it('se tait quand les jours sans séance ne suivent aucune règle', () => {
    const scattered = sessionDays(show({ sessions: ['2027-01-02T19:00Z', '2027-02-13T19:00Z'] }), NOW)
    expect(closedSentence(scattered, NOW)).toBeNull()
    const daily = sessionDays(show({ sessions: FANTOME.slice(0, 4) }), NOW)
    expect(closedSentence(daily, NOW)).toBeNull()
  })

  it('une exposition ouverte dit jusqu’à quelle heure, et son jour de fermeture', () => {
    const open = Array.from({ length: 28 }, (_, i) => new Date(Date.UTC(2026, 11, 28 + i, 9))).filter((d) => d.getUTCDay() !== 2).map((d) => d.toISOString())
    const v = runView(show({ category: { slug: 'expos' }, sessions: open, sessionMinutes: 540, endDate: '2027-01-24T18:00:00Z' }), new Date('2026-12-28T11:00:00Z'))!
    expect(txt(v.primary)).toBe('Ouvert jusqu’à 19 h')
    expect(v.closed).toBe('Fermé les mardis.')
  })
})

describe('« terminée » seulement quand ça ne revient pas (FIC-007)', () => {
  const expo = show({ category: { slug: 'expos' }, startDate: '2026-12-28T09:00:00Z', endDate: '2026-12-28T17:00:00Z' })
  it('annonce la réouverture', () => {
    const p = pauseView(expo, new Date('2026-12-28T19:00:00Z'), new Date('2026-12-29T09:00:00Z'))
    expect(txt(`${p.lead} ${p.rest}`)).toBe('Fermé pour ce soir. Rouvre mardi 29 décembre à 10 h.')
    expect(txt(p.when!.primary)).toBe('Mardi 29 décembre, 10 h')
    expect(p.when!.secondary).toBe('Prochaine ouverture')
  })
  it('sans jour sûr, ne promet rien', () => {
    expect(pauseView(expo, new Date('2026-12-28T19:00:00Z'), null)).toEqual({ lead: 'Fermé pour ce soir.', rest: null, when: null })
  })
})

describe('prix et bouton (CAT-004, FIC-004, FIC-005)', () => {
  const base = { priceMin: 1500, priceMax: 1500, priceStatus: 'paid' as const, bookingUrl: 'https://b.fr/1', sourceUrl: 'https://s.fr/1', entryMode: null, source: 'billetreduc' }
  it('« dès » quand le prix dépend du jour ou de la place', () => {
    const e = { ...base, priceFrom: true }
    expect(txt(cardPrice(e).label)).toBe('dès 15 €')
    expect(formatPrice(e).label).toBe('Dès 15 €')
    expect(txt(priceFact(e).primary)).toBe('dès 15 €')
    expect(priceFact(e).secondary).toBe('Le prix dépend du jour et de la place')
    expect(txt(eventAction(e)!.detail)).toBe('dès 15 €')
    expect(txt(cardPrice(base).label)).toBe('15 €')
  })
  it('un prix de groupe se lit', () => {
    const e = { ...base, priceMin: 15450, priceMax: 15450, priceGroup: true }
    expect(txt(priceFact(e).primary)).toBe('154,50 € pour le groupe')
    expect(txt(cardPrice(e).label)).toBe('154,50 € pour le groupe')
  })
  it('entrée libre : on vient, on ne s’inscrit pas', () => {
    const e = { ...base, priceMin: 0, priceMax: 0, priceStatus: 'free' as const, entryMode: 'open' as const }
    expect(priceFact(e)).toEqual({ primary: 'Entrée libre', secondary: 'Sans réservation, dans la limite des places', tone: 'free' })
    expect(eventAction(e)).toMatchObject({ label: 'Voir les infos', detail: null })
    expect(eventAction({ ...e, entryMode: 'registration' })).toMatchObject({ label: 'S’inscrire', detail: 'gratuit' })
    expect(eventAction({ ...e, entryMode: null })!.label).toBe('Voir les infos')
  })
  it('une consommation obligatoire est écrite', () => {
    const e = { ...base, priceMin: 0, priceMax: 0, priceStatus: 'free' as const, entryMode: 'open' as const, priceCondition: 'consommation' as const }
    expect(priceFact(e).secondary).toBe('Consommation obligatoire. Sans réservation, dans la limite des places')
  })
  it('un article sans prix ne dit pas « Réserver »', () => {
    const e = { ...base, priceMin: 0, priceMax: 0, priceStatus: 'unknown' as const }
    expect(eventAction(e)!.label).toBe('Réserver')
    expect(eventAction({ ...e, source: 'sortiraparis' })!.label).toBe('Voir les infos')
  })
})
