import { existsSync } from 'fs'
import { resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { CATEGORIES } from './events/taxonomy'
import { JUNO, JUNO_ADS, adAnchor, adFor, adOfDay, adsHidden, nextAd } from './juno'

const at = (iso: string) => new Date(iso)
const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i + 1}`)

describe('pubs pour Juno (PUB-001)', () => {
  it('en montre une par jour, à tour de rôle, à la date de Paris', () => {
    const days = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'].map((d) => adOfDay(at(`${d}T12:00:00Z`)))
    expect(new Set(days.slice(0, 3)).size).toBe(3)
    expect(days.slice(3)).toEqual(days.slice(0, 3))
    // 23 h 30 en temps universel, c'est déjà le lendemain à Paris.
    expect(adOfDay(at('2026-12-28T23:30:00Z'))).toBe(days[1])
  })

  it('plus bas dans la page, en montre une autre : celle du lendemain (PUB-002)', () => {
    const day = at('2026-12-30T12:00:00Z')
    expect(nextAd(adOfDay(day))).toBe(adOfDay(at('2026-12-31T12:00:00Z')))
    for (const ad of JUNO_ADS) expect(nextAd(ad)).not.toBe(ad)
  })

  it('va avec la sortie sur une fiche', () => {
    const day = at('2026-12-28T12:00:00Z')
    const by = (ad: string) => CATEGORIES.map((c) => c.slug).filter((slug) => adFor(slug, day) === ad).sort()
    expect(by('fete')).toEqual(['concerts', 'danse', 'festivals', 'soirees', 'spectacles'])
    expect(by('studio')).toEqual(['cinema', 'conferences', 'expos'])
    expect(by('mariage')).toEqual(['ateliers', 'sport', 'theatre', 'visites'])
    expect(adFor(null, day)).toBe(adOfDay(day))
    expect(adFor('constructor', day)).toBe(adOfDay(day))
  })

  it('se place après la 12e sortie, dans une liste de 20 au moins', () => {
    expect(adAnchor(ids(19))).toBeNull()
    expect(adAnchor(ids(20))).toBe('s12')
    expect(adAnchor(ids(30))).toBe('s12')
  })

  it('reste masquée 30 jours, puis revient', () => {
    const closed = Date.parse('2026-12-30T10:00:00Z')
    const day = 86_400_000
    expect(adsHidden(String(closed), closed)).toBe(true)
    expect(adsHidden(String(closed), closed + 30 * day - 1)).toBe(true)
    expect(adsHidden(String(closed), closed + 30 * day)).toBe(false)
    expect(adsHidden(null, closed)).toBe(false)
    expect(adsHidden('oui', closed)).toBe(false)
  })

  it('ouvre Juno et sert ses photos depuis Paname Club', () => {
    for (const ad of JUNO_ADS) {
      expect(new URL(JUNO[ad].href).origin).toBe('https://www.wearejuno.fr')
      expect(existsSync(resolve(__dirname, `../../public/juno/${ad}.webp`))).toBe(true)
    }
  })
})
