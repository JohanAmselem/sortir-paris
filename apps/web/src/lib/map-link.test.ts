import { describe, expect, it } from 'vitest'
import { listHref, mapHref } from './map-link'

const s = (q = '') => new URLSearchParams(q)

describe('Carte ⇄ liste', () => {
  it('garde le jour et les filtres de la page', () => {
    expect(mapHref('/ce-soir', s('free=1'))).toBe('/carte?when=tonight&free=1')
    expect(mapHref('/ce-week-end', s('cat=concerts&arr=11e'))).toBe('/carte?when=weekend&cat=concerts&arr=11e')
    expect(mapHref('/gratuit', s())).toBe('/carte?free=1')
    expect(mapHref('/agenda', s('when=2027-01-02&max=20&cursor=abc'))).toBe('/carte?when=2027-01-02&max=20')
    expect(mapHref('/agenda/2027-03/concerts', s())).toBe('/carte?when=2027-03&cat=concerts')
  })
  it('sans contexte, la carte seule (qui s’ouvre sur « Ce soir »)', () => {
    for (const p of ['/', '/mes-sorties', '/lieux/la-cigale', '/carte']) expect(mapHref(p, s('when=week'))).toBe('/carte')
  })
  it('le retour rend la même liste', () => {
    for (const [path, q] of [['/ce-soir', 'free=1'], ['/ce-week-end', 'cat=expos'], ['/agenda', 'when=2027-01-02&cat=concerts&max=20'], ['/agenda', 'when=week&q=jazz']] as const) {
      const map = new URL(mapHref(path, s(q)), 'https://x')
      map.searchParams.set('lat', '48.85')
      map.searchParams.set('zoom', '12')
      expect(listHref(map.searchParams)).toBe(`${path}?${q}`)
    }
    expect(listHref(s('lat=48.8&zoom=12'))).toBe('/agenda')
  })
})
