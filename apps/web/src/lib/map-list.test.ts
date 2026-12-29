import { describe, expect, it } from 'vitest'
import { boxAbove, countLine, groupRows, isOneDay, listParams, listTitle, rowTime, rowsIn, zoneLine, type MapRow } from './map-list'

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
    const g = groupRows([row('commence', '2026-12-28T17:00:00Z'), row('inconnue', '2026-12-28T18:00:00Z', { timeKnown: undefined }), row('vingt', '2026-12-28T19:00:00Z'), row('dixneuf', '2026-12-28T18:00:00Z')], NOW, 'tonight')
    expect(g.map((x) => [x.label, x.rows.map((r) => r.slug)])).toEqual([
      [null, ['dixneuf', 'vingt', 'inconnue']],
      ['Déjà commencé', ['commence']],
    ])
  })
  it('plusieurs jours : un titre par jour, minuit et demi compte pour la veille', () => {
    const g = groupRows([row('mercredi', '2026-12-30T19:00:00Z'), row('nuit', '2026-12-29T23:30:00Z'), row('mardi', '2026-12-29T19:00:00Z')], NOW, 'week')
    expect(g.map((x) => [x.label, x.rows.map((r) => r.slug)])).toEqual([
      ['Demain, mardi 29 décembre', ['mardi', 'nuit']],
      ['Mercredi 30 décembre', ['mercredi']],
    ])
  })
  it('demain : une séance de ce soir ne passe pas pour celle de demain', () => {
    const g = groupRows([row('cesoir', '2026-12-28T19:00:00Z'), row('neuf', '2026-12-29T08:00:00Z')], NOW, 'tomorrow')
    expect(g.map((x) => [x.label, x.rows.map((r) => r.slug)])).toEqual([
      [null, ['neuf']],
      ['Séances à vérifier', ['cesoir']],
    ])
    expect(g[1].rows[0].timeKnown).toBeUndefined()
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

describe('la liste de l’appli (APP-003)', () => {
  const zone = { west: 2.2, south: 48.8, east: 2.4, north: 49 }
  it('ne compte que la partie de carte visible au-dessus du panneau', () => {
    const seen = boxAbove(zone, 0.65)
    expect(seen.north).toBe(49)
    expect(seen.south).toBeCloseTo(48.93, 6)
    const rows = [row('nord', '2026-12-28T19:00:00Z', { lat: 48.95 }), row('sous-le-panneau', '2026-12-28T19:00:00Z', { lat: 48.85 }), row('ailleurs', '2026-12-28T19:00:00Z', { lat: 48.95, lng: 2.5 })]
    expect(rowsIn(rows, seen).map((r) => r.slug)).toEqual(['nord'])
    expect(rowsIn(rows, zone).map((r) => r.slug)).toEqual(['nord', 'sous-le-panneau'])
  })
  it('annonce le nombre avec le moment, et se tait si la liste est incomplète', () => {
    expect(countLine(303, 'outings', false, 'ce soir')).toBe('303 sorties ce soir')
    expect(countLine(1, 'outings', false, 'demain')).toBe('1 sortie demain')
    expect(countLine(2500, 'outings', true, 'ce mois-ci')).toBe('Sorties ce mois-ci')
  })
  it('barre repliée : ne range pas le cinéma sous « sorties »', () => {
    expect(zoneLine(52, true)).toBe('52 sorties et séances dans cette zone')
    expect([zoneLine(1, true), zoneLine(0, true)]).toEqual(['1 sortie ou séance dans cette zone', '0 sortie ou séance dans cette zone'])
    expect([zoneLine(12, false), zoneLine(1, false)]).toEqual(['12 sorties dans cette zone', '1 sortie dans cette zone'])
  })
})
