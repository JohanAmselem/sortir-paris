import { describe, expect, it } from 'vitest'
import { reportText } from '../reports'
import { dateCorrection, priceCorrection, stateCorrection, titleCorrection } from './correction'
import { byExposure, exposureLabel, motifsOf, type Exposure, type Suspect } from './motifs'

const NOW = new Date('2026-12-28T17:45:00Z')
const fine: Suspect = {
  startDate: '2026-12-28T19:00:00.000Z',
  timeKnown: true,
  longRun: false,
  priceMin: 3500,
  priceBefore: null,
  priceChangedAt: null,
  bookingUrl: 'https://exemple.test/a',
  linkFailures: 0,
  soldOutBy: null,
  categoryDoubt: false,
  categorySlug: 'concerts',
  sourceChanges: [],
}
const keys = (s: Partial<Suspect>) => motifsOf({ ...fine, ...s }, NOW).map((m) => m.key)
const labels = (s: Partial<Suspect>) => motifsOf({ ...fine, ...s }, NOW).map((m) => m.label)

describe('motifs (CAT-008)', () => {
  it('ne dit rien d’une fiche sans doute', () => expect(keys({})).toEqual([]))
  it('écrit les quatre motifs validés, les plus graves d’abord', () => {
    expect(labels({ linkFailures: 1, timeKnown: false, soldOutBy: 'Dice', priceBefore: 2000, priceChangedAt: '2026-12-27T08:00:00Z' })).toEqual(['lien cassé', 'signalé complet', 'prix changé hier', 'heure manquante'])
  })
  it('dit « hier » au jour de Paris, et se tait après deux jours', () => {
    expect(labels({ priceBefore: 2000, priceChangedAt: '2026-12-27T23:30:00Z' })).toEqual(['prix changé aujourd’hui'])
    expect(labels({ priceBefore: 2000, priceChangedAt: '2026-12-25T10:00:00Z' })).toEqual([])
  })
  it('n’attend pas d’heure pour une expo', () => expect(keys({ timeKnown: false, longRun: true })).toEqual([]))
  it('ne réclame pas l’heure d’une sortie dans deux mois', () => {
    expect(keys({ timeKnown: false, startDate: '2027-01-20T11:00:00Z' })).toEqual(['hour'])
    expect(keys({ timeKnown: false, startDate: '2027-03-01T11:00:00Z' })).toEqual([])
  })
  it('« c’est juste » ne vaut que pour ce qui a été vu', () => {
    const seen = (priceMin: number) => motifsOf({ ...fine, priceMin, priceBefore: 2000, priceChangedAt: '2026-12-28T08:00:00Z' }, NOW)[0].seen
    expect(seen(3500)).not.toBe(seen(4200))
  })
})

describe('ordre', () => {
  const x = (id: string, exposure: Partial<Exposure>, s: Partial<Suspect>) => ({ id, exposure: { place: 'views', rank: 0, views: 0, ...exposure } as Exposure, motifs: motifsOf({ ...fine, ...s }, NOW) })
  it('met une fiche de l’accueil au lien cassé devant tout le reste', () => {
    const list = [
      x('vues', { views: 900 }, { linkFailures: 2 }),
      x('soir', { place: 'tonight' }, { linkFailures: 1 }),
      x('accueil-heure', { place: 'home', rank: 0 }, { timeKnown: false }),
      x('accueil-lien', { place: 'home', rank: 30 }, { linkFailures: 1 }),
      x('peu', { views: 3 }, { linkFailures: 2 }),
    ]
    expect(byExposure(list).map((e) => e.id)).toEqual(['accueil-lien', 'accueil-heure', 'soir', 'vues', 'peu'])
  })
  it('dit où la fiche est vue', () => {
    expect(exposureLabel({ place: 'home', rank: 0, views: 1 })).toBe('Sur l’accueil · 1 vue')
    expect(exposureLabel({ place: 'views', rank: 0, views: 0 })).toBe('Peu vue')
  })
})

describe('corrections (CAT-009)', () => {
  it('garde l’heure de Paris, été comme hiver', () => {
    expect(dateCorrection('2027-01-14', '20:30', '', { end: false })).toMatchObject({ value: { start_date: '2027-01-14T19:30:00.000Z', end_date: null, time_known: true }, watched: ['start_date', 'time_known'] })
    expect(dateCorrection('2027-07-14', '20:30', '', { end: false })).toMatchObject({ value: { start_date: '2027-07-14T18:30:00.000Z' } })
    expect(dateCorrection('2027-01-14', '', '2027-02-20', { end: true })).toMatchObject({ value: { time_known: false }, watched: ['start_date', 'time_known', 'end_date'] })
  })
  it('refuse une date impossible ou une fin avant le début', () => {
    expect(dateCorrection('2027-02-31', '20:30', '', { end: false })).toHaveProperty('error')
    expect(dateCorrection('2027-02-20', '20:30', '2027-02-10', { end: false })).toHaveProperty('error')
    expect(dateCorrection('demain', '', '', { end: false })).toHaveProperty('error')
  })
  it('lit un prix écrit à la française', () => {
    expect(priceCorrection('12,50 €', true)).toMatchObject({ value: { price_min: 1250, price_max: 1250, price_status: 'paid', price_from: true } })
    expect(priceCorrection('0', true)).toMatchObject({ value: { price_status: 'free', is_free: true, price_from: false } })
    for (const bad of ['', 'gratuit', '-3', '99999']) expect(priceCorrection(bad, false)).toHaveProperty('error')
  })
  it('n’accepte que les états proposés', () => {
    expect(stateCorrection('hidden')).toEqual({ value: { status: 'draft' }, watched: ['status'] })
    expect(stateCorrection('active')).toHaveProperty('error')
    expect(titleCorrection(' a ')).toHaveProperty('error')
  })
  it('range un signalement après un lien cassé, avant un prix qui bouge, et compte les visiteurs', () => {
    const e = { startDate: '2027-01-20T19:00:00Z', timeKnown: true, longRun: false, priceMin: 2000, priceBefore: 1500, priceChangedAt: '2026-12-28T08:00:00Z', bookingUrl: 'x', linkFailures: 1, soldOutBy: null, categoryDoubt: false, categorySlug: null, sourceChanges: [], reports: { text: reportText([{ kind: 'price', n: 1 }, { kind: 'soldout', n: 3 }]), last: 'x' } }
    const got = motifsOf(e, new Date('2026-12-28T17:45:00Z'))
    expect(got.map((m) => m.key)).toEqual(['link', 'report', 'price'])
    expect(got[1].detail).toBe('3 visiteurs signalent : c’est complet. 1 visiteur signale : mauvais prix.')
  })
})
