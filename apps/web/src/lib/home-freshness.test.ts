import { describe, expect, it } from 'vitest'
import { homeIsStale, isOtherDay } from './home-freshness'

const at = (iso: string) => new Date(iso)
const stale = (loaded: string, now: string) => homeIsStale(at(loaded).getTime(), at(now))

describe('accueil de l’appli resté ouvert (APP-001)', () => {
  it('ouvert à 23 h 50, regardé à 0 h 10 : la date a changé', () => {
    expect(stale('2026-12-28T22:50:00Z', '2026-12-28T22:59:00Z')).toBe(false)
    expect(stale('2026-12-28T22:50:00Z', '2026-12-28T23:10:00Z')).toBe(true)
  })
  it('ouvert la veille au soir, regardé à 11 h', () => {
    expect(stale('2026-12-28T21:15:00Z', '2026-12-29T10:00:00Z')).toBe(true)
    expect(isOtherDay(at('2026-12-28T21:15:00Z').getTime(), at('2026-12-29T10:00:00Z'))).toBe(true)
  })
  it('à 4 h, « cette nuit » laisse la place au soir qui vient', () => {
    expect(stale('2026-12-29T02:50:00Z', '2026-12-29T02:59:00Z')).toBe(false)
    expect(stale('2026-12-29T02:50:00Z', '2026-12-29T03:01:00Z')).toBe(true)
  })
  it('le même jour : après 30 minutes seulement', () => {
    expect(stale('2026-12-29T10:00:00Z', '2026-12-29T10:29:00Z')).toBe(false)
    expect(stale('2026-12-29T10:00:00Z', '2026-12-29T10:30:00Z')).toBe(true)
    expect(isOtherDay(at('2026-12-29T10:00:00Z').getTime(), at('2026-12-29T10:30:00Z'))).toBe(false)
  })
  it('rien de chargé : c’est au premier chargement de faire', () => expect(homeIsStale(0, at('2026-12-29T10:30:00Z'))).toBe(false))
})
