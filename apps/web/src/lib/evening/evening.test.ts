import { describe, expect, it } from 'vitest'
import { backDate, distinctReasons, eventEnd, nextChoice, pickThree, rankEvening, travelMinutes } from './evening'
import { STATIONS, findStation, nearestStation, stationBySlug } from './stations'
import type { CardEvent } from '../events/types'

// Mercredi 23 décembre 2026, 18 h à Paris.
const now = new Date('2026-12-23T17:00:00Z')
const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 23, h - 1, m)).toISOString()
let n = 0
const ev = (o: Partial<CardEvent> & { cat?: string; lat?: number; lng?: number } = {}): CardEvent => {
  const id = `e${++n}`
  return {
    id, slug: id, title: `Sortie ${id}`, shortDesc: null, imageUrl: null, startDate: at(20), endDate: null, timeKnown: true,
    priceMin: 2000, priceMax: 2000, priceStatus: 'paid', isFree: false, saveCount: 0, qualityScore: 0,
    category: { slug: o.cat ?? 'concerts', name: o.cat ?? 'Concerts', icon: null },
    venue: { name: `Lieu ${id}`, slug: `lieu-${id}`, arrondissement: '11e', lat: o.lat ?? 48.867, lng: o.lng ?? 2.364 },
    ...o,
  }
}
const station = stationBySlug('republique')!

describe('stations', () => {
  it('retrouve une station écrite à la main', () => {
    expect(findStation('république')?.name).toBe('République')
    expect(findStation('Chatelet')?.name).toBe('Châtelet')
    expect(findStation('denfert')?.slug).toContain('denfert-rochereau')
    expect(findStation('xyz')).toBeNull()
    expect(findStation('')).toBeNull()
  })
  it('trouve la plus proche, rien hors de la zone', () => {
    expect(nearestStation({ lat: 48.8675, lng: 2.3638 })?.slug).toBe('republique')
    expect(nearestStation({ lat: 45.76, lng: 4.83 })).toBeNull()
  })
  it('chaque nom de la liste redonne sa station', () => {
    expect(STATIONS.filter((s) => findStation(s.name)?.slug !== s.slug)).toEqual([])
  })
})

describe('trois choix', () => {
  it('estime les trajets par 5 minutes', () => {
    expect(travelMinutes(0.1)).toBe(5)
    expect(travelMinutes(1)).toBe(20)
    expect(travelMinutes(4)).toBe(35)
  })
  it('distingue une fin connue d’une durée habituelle', () => {
    expect(eventEnd(ev({ endDate: at(22) }))).toEqual({ at: new Date(at(22)), known: true })
    expect(eventEnd(ev({ cat: 'theatre' }))).toEqual({ at: new Date(at(21, 30)), known: false })
    expect(eventEnd(ev({ cat: 'soirees' })).at).toBeNull()
  })
  it('0 h 30 est la nuit qui suit', () => {
    expect(backDate('0030', now)?.toISOString()).toBe('2026-12-23T23:30:00.000Z')
    expect(backDate('2330', now)?.toISOString()).toBe('2026-12-23T22:30:00.000Z')
    expect(backDate('libre', now)).toBeNull()
  })
  it('écarte ce qu’on ne peut pas rejoindre, ce qui finit trop tard, ce qui n’a pas d’heure', () => {
    const late = ev({ startDate: at(22) })
    const ok = ev({ cat: 'theatre' })
    const list = [ev({ startDate: at(18, 1) }), late, ok, ev({ timeKnown: false }), ev({ cat: 'soirees' }), ev({ title: 'Stage vacances de décembre' }), ev({ endDate: '2027-01-10T20:00:00Z' })]
    expect(rankEvening(list, { station, back: '2330', now }).map((c) => c.event.id)).toEqual([ok.id])
  })
  it('propose trois genres et trois lieux différents, puis change sans répéter', () => {
    const list = [ev(), ev(), ev({ cat: 'theatre' }), ev({ cat: 'danse' }), ev({ cat: 'soirees' })]
    const pool = rankEvening(list, { station, back: 'libre', now })
    const shown = pickThree(pool)
    expect(new Set(shown.map((c) => c.event.category?.slug)).size).toBe(3)
    const seen = new Set(shown.map((c) => c.event.id))
    const next = nextChoice(pool, shown.slice(1), seen)!
    expect(seen.has(next.event.id)).toBe(false)
    expect(nextChoice(pool, shown.slice(1), new Set(list.map((e) => e.id)))).toBeNull()
  })
  it('donne une raison différente à chacune quand c’est possible', () => {
    const free = { priceStatus: 'free' as const, priceMin: 0, priceMax: 0 }
    const pool = rankEvening([ev(free), ev({ ...free, cat: 'theatre' })], { station, back: 'libre', now })
    expect(new Set(distinctReasons(pool)).size).toBe(2)
  })
})
