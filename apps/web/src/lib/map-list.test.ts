import { describe, expect, it } from 'vitest'
import { groupRows, isOneDay, listParams, listTitle, rowTime, rowsIn, type MapRow } from './map-list'

const NOW = new Date('2026-12-28T17:45:00Z') // lundi 28 décembre, 18 h 45 à Paris
const row = (slug: string, start: string, more: Partial<MapRow> = {}): MapRow => ({ slug, title: slug, start, timeKnown: true, price: '10 €', venue: 'Salle', lat: 48.86, lng: 2.35, ...more })

describe('heure d’une ligne (CAR-003)', () => {
  it('donne l’heure de Paris, jamais une heure supposée', () => {
    expect(rowTime(row('a', '2026-12-28T18:00:00Z'), NOW)).toBe('19\u00a0h')
    expect(rowTime(row('a', '2026-12-28T18:15:00Z'), NOW)).toBe('19\u00a0h\u00a015')
    expect(rowTime(row('a', '2026-12-28T23:00:00Z', { timeKnown: undefined }), NOW)).toBe('Heure à vérifier')
  })
  it('dit la fin quand la source la donne', () => {
    expect(rowTime(row('a', '2026-12-28T09:00:00Z', { until: '2026-12-28T20:00:00Z' }), NOW)).toBe('Jusqu’à 21\u00a0h')
    expect(rowTime(row('a', '2026-12-28T17:00:00Z'), NOW)).toBe('En cours')
    expect(rowTime(row('a', '2026-12-28T09:00:00Z', { until: '2026-12-28T17:00:00Z' }), NOW)).toBe('En cours')
  })
})

describe('ordre', () => {
  it('ce soir : par heure, puis à vérifier, puis déjà commencé', () => {
    const g = groupRows([row('commence', '2026-12-28T17:00:00Z'), row('inconnue', '2026-12-28T18:00:00Z', { timeKnown: undefined }), row('vingt', '2026-12-28T19:00:00Z'), row('dixneuf', '2026-12-28T18:00:00Z')], NOW, true)
    expect(g.map((x) => [x.label, x.rows.map((r) => r.slug)])).toEqual([
      [null, ['dixneuf', 'vingt', 'inconnue']],
      ['Déjà commencé', ['commence']],
    ])
  })
  it('plusieurs jours : un titre par jour, minuit et demi compte pour la veille', () => {
    const g = groupRows([row('mercredi', '2026-12-30T19:00:00Z'), row('nuit', '2026-12-29T23:30:00Z'), row('mardi', '2026-12-29T19:00:00Z')], NOW, false)
    expect(g.map((x) => [x.label, x.rows.map((r) => r.slug)])).toEqual([
      ['Demain, mardi 29 décembre', ['mardi', 'nuit']],
      ['Mercredi 30 décembre', ['mercredi']],
    ])
  })
})

describe('titre et filtres', () => {
  it('nomme la période', () => {
    expect(['tonight', 'tomorrow', 'weekend', 'week', '2027-02', '2026-12-29', '2027-03-04', '2027-03-04..2027-03-08'].map((w) => listTitle(w, NOW))).toEqual([
      'Ce soir, par heure',
      'Demain, par heure',
      'Ce week-end, par date',
      'Les 7 prochains jours, par date',
      'Février 2027, par date',
      'Demain, par heure',
      'Jeudi 4 mars 2027, par heure',
      'Période choisie, par date',
    ])
    expect(['tonight', '2027-03-04', 'week', '2027-03'].map(isOneDay)).toEqual([true, true, false, false])
  })
  it('sépare Sorties et Cinéma sans toucher aux autres filtres', () => {
    const f = new URLSearchParams('when=tonight&free=1')
    expect(listParams(f, 'outings').toString()).toBe('when=tonight&free=1&xcat=cinema')
    expect(listParams(new URLSearchParams('when=tonight&xcat=cinema'), 'cinema').toString()).toBe('when=tonight&cat=cinema')
    expect(listParams(new URLSearchParams('when=tonight&cat=expos'), 'cinema').toString()).toBe('when=tonight&cat=expos')
    expect(f.toString()).toBe('when=tonight&free=1')
  })
  it('garde ce qui est dans la zone, ou autour de la station', () => {
    const rows = [row('ici', NOW.toISOString()), row('loin', NOW.toISOString(), { lng: 2.45 })]
    expect(rowsIn(rows, { west: 2.3, south: 48.8, east: 2.4, north: 48.9 }).map((r) => r.slug)).toEqual(['ici'])
    expect(rowsIn(rows, { lat: 48.8675, lng: 2.3638, km: 1.5 }).map((r) => r.slug)).toEqual(['ici'])
    expect(rowsIn(rows, null)).toHaveLength(2)
  })
})
