import { describe, expect, it } from 'vitest'
import { askedLine, backDate, changeOne, comparedReasons, eventEnd, leaveLabel, leaveOptions, nextChoice, nothingTitle, pickThree, priceForPeople, rankEvening, tightLabel, timeline, travelMinutes, unlocks, type EveningCriteria } from './evening'
import { STATIONS, findStation, nearestStation, stationBySlug, suggestStations } from './stations'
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
const libre: EveningCriteria = { station, budget: 'tous', back: 'libre', leave: 'maintenant' }
const rank = (list: CardEvent[], o: Partial<EveningCriteria> = {}, when = now) => rankEvening(list, { ...libre, ...o, now: when })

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
  it('propose pendant qu’on écrit : ce qui commence ainsi, puis ce qui porte ce mot', () => {
    expect(suggestStations('r')).toEqual([])
    expect(suggestStations('répu')[0].name).toBe('République')
    const lazare = suggestStations('lazare').map((s) => s.name)
    expect(lazare).toContain('Saint-Lazare')
    expect(suggestStations('port').length).toBe(5)
    expect(suggestStations('port').every((s) => s.slug.startsWith('port'))).toBe(true)
    expect(suggestStations('zzzz')).toEqual([])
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
    expect(rank(list, { back: '2330' }).map((c) => c.event.id)).toEqual([ok.id])
  })
  it('propose trois genres et trois lieux différents, puis change sans répéter', () => {
    const list = [ev(), ev(), ev({ cat: 'theatre' }), ev({ cat: 'danse' }), ev({ cat: 'soirees' })]
    const pool = rank(list)
    const shown = pickThree(pool)
    expect(new Set(shown.map((c) => c.event.category?.slug)).size).toBe(3)
    const seen = new Set(shown.map((c) => c.event.id))
    const next = nextChoice(pool, shown.slice(1), seen)!
    expect(seen.has(next.event.id)).toBe(false)
    expect(nextChoice(pool, shown.slice(1), new Set(list.map((e) => e.id)))).toBeNull()
  })
})

describe('le calcul montré (TRO-001)', () => {
  it('compte 10 minutes d’avance et 10 pour sortir', () => {
    const [c] = rank([ev({ startDate: at(21, 15), endDate: at(22, 15), lat: 48.8575, lng: 2.3514 })])
    const t = timeline(c)
    expect(t.start.getTime() - t.leave.getTime()).toBe((c.travelMin + 10) * 60_000)
    expect(t.back!.getTime() - t.end!.getTime()).toBe((c.travelMin + 10) * 60_000)
    expect(t.endKnown).toBe(true)
  })
  it('fin à 20 h 50 et 20 min de trajet : pas pour qui rentre avant 21 h', () => {
    const e = ev({ startDate: at(19, 30), endDate: at(20, 50), lat: 48.8575, lng: 2.3514 })
    expect(rank([e], { back: '2100' })).toEqual([])
    expect(rank([e], { back: '2230' })).toHaveLength(1)
  })
  it('écarte ce qu’on ne rejoint pas avec 10 minutes d’avance', () => {
    // 5 minutes de trajet : il faut 15 minutes.
    expect(rank([ev({ startDate: at(18, 14) })])).toEqual([])
    expect(rank([ev({ startDate: at(18, 15) })])).toHaveLength(1)
  })
  it('dit quand la marge ne tient plus', () => {
    const [c] = rank([ev({ startDate: at(20) })])
    expect(tightLabel(c, new Date(at(19, 45)))).toBeNull()
    expect(tightLabel(c, new Date(at(19, 50)))).toBe('Trop juste : 5 min d’avance')
    expect(tightLabel(c, new Date(at(19, 55)))).toBe('Trop tard : ça commence avant ton arrivée')
  })
  it('23 h 59 est une date sans heure, pas une fin', () => {
    expect(eventEnd(ev({ cat: 'theatre', endDate: at(23, 59) }))).toEqual({ at: new Date(at(21, 30)), known: false })
  })
})

describe('à 19 h, à deux, 25 € chacun, rentrés avant 21 h (TRO-002)', () => {
  it('garde ce qui tient dans les quatre critères', () => {
    const ok = ev({ startDate: at(19, 30), endDate: at(20, 30), priceMin: 1800, priceMax: 1800 })
    const list = [ok, ev({ startDate: at(19, 10), endDate: at(20) }), ev({ startDate: at(19, 30), endDate: at(20, 30), priceMin: 2600, priceMax: 2600 }), ev({ startDate: at(19, 30), endDate: at(20, 50) }), ev({ startDate: at(19, 30), endDate: at(20, 30), priceStatus: 'unknown', priceMin: 0, priceMax: 0 })]
    expect(rank(list, { leave: '1900', budget: '25', back: '2100' }).map((c) => c.event.id)).toEqual([ok.id])
  })
  it('donne le prix de chacun et le total', () => {
    expect(priceForPeople(ev({ priceMin: 1800, priceMax: 1800 }), 2)).toBe('18 € par personne · 36 € à 2')
    expect(priceForPeople(ev({ priceMin: 1095, priceMax: 2500 }), 2)).toBe('dès 10,95 € par personne · dès 21,90 € à 2')
    expect(priceForPeople(ev(), 1)).toBeNull()
    expect(priceForPeople(ev({ priceGroup: true }), 4)).toBeNull()
    expect(priceForPeople(ev({ priceStatus: 'free', priceMin: 0, priceMax: 0 }), 2)).toBeNull()
  })
  it('ne propose que des départs à venir', () => {
    expect(leaveOptions(now).slice(0, 3)).toEqual(['maintenant', '1830', '1900'])
    expect(leaveOptions(new Date('2026-12-24T00:30:00Z'))).toEqual(['maintenant'])
  })
})

describe('ce qui débloquerait (TRO-003)', () => {
  const free = { priceStatus: 'free' as const, priceMin: 0, priceMax: 0 }
  const list = [ev({ endDate: at(21) }), ev({ cat: 'theatre', endDate: at(21, 30) }), ev({ ...free, startDate: at(22), endDate: at(23, 30) }), ev({ ...free, cat: 'danse', startDate: at(22), endDate: at(23, 30) }), ev({ ...free, cat: 'theatre', startDate: at(22), endDate: at(23, 30) })]
  it('chiffre le plus petit changement utile, un seul critère à la fois', () => {
    expect(rank(list, { budget: 'gratuit', back: '2230' })).toEqual([])
    expect(unlocks(list, { ...libre, budget: 'gratuit', back: '2230' }, 'tonight', now).map((u) => [u.label, u.count])).toEqual([
      ['20 € maximum, même heure', 2],
      ['Gratuit, rentré avant 0 h 30', 3],
      ['Mêmes critères, demain soir', null],
    ])
    expect(unlocks(list, { ...libre }, 'tonight', now)).toEqual([])
  })
  it('le nombre annoncé est celui qu’on voit', () => {
    const [u] = unlocks(list, { ...libre, budget: 'gratuit', back: '2230' }, 'tonight', now)
    expect(pickThree(rank(list, u))).toHaveLength(u.count!)
  })
  it('dit ce qui manque', () => {
    expect(nothingTitle('gratuit', '2230', 'tonight')).toBe('Rien de gratuit qui finit à temps ce soir')
    expect(nothingTitle('20', 'libre', 'tomorrow')).toBe('Rien à 20 € ou moins demain soir')
    expect(nothingTitle('tous', 'libre', 'tonight')).toBe('Rien à rejoindre à temps ce soir')
  })
})

describe('une vraie raison (TRO-004)', () => {
  const free = { priceStatus: 'free' as const, priceMin: 0, priceMax: 0 }
  const venue = (name: string) => ({ name, slug: name, arrondissement: '4e', lat: 48.867, lng: 2.364, signature: true })
  it('jamais « Une grande salle » pour le Point Virgule', () => {
    const shown = pickThree(rank([ev({ cat: 'spectacles', endDate: at(21), venue: venue('Le Point Virgule') }), ev({ venue: venue('La Cigale') }), ev({ ...free, cat: 'danse', venue: venue('Sans jauge') })]))
    expect(comparedReasons(shown).map((r) => r?.replace(/\u00a0/g, " "))).toEqual(['La plus courte : fini à 21 h', 'Le seul concert', 'La seule gratuite'])
  })
  it('la taille d’un lieu seulement quand toutes sont connues', () => {
    const shown = pickThree(rank([ev({ cat: 'spectacles', venue: venue('Le Point Virgule') }), ev({ venue: venue('La Cigale') }), ev({ cat: 'theatre', venue: venue('Les Trois Baudets') })]))
    expect(comparedReasons(shown)[1]).toBe('Le plus grand lieu des trois')
  })
  it('se tait quand rien ne distingue', () => {
    expect(comparedReasons(rank([ev(), ev()]))).toEqual([null, null])
    expect(comparedReasons(rank([ev()]))).toEqual([null])
  })
})

describe('les spectacles qui se rejouent (TRO-005)', () => {
  const run = { cat: 'theatre', endDate: '2027-03-10T20:00:00Z' }
  it('entrent seulement quand la séance est sûre', () => {
    expect(rank([ev(run)])).toEqual([])
    const [c] = rank([ev({ ...run, session: { minutes: 75 } })])
    expect([c.endsAt, c.endKnown, c.event.endDate]).toEqual([at(21, 15), true, at(21, 15)])
    const [d] = rank([ev({ ...run, session: { minutes: null } })])
    expect([d.endsAt, d.endKnown, d.event.endDate]).toEqual([at(21, 30), false, null])
  })
})

describe('dans l’appli (APP-002)', () => {
  it('rappelle ce qu’on a demandé, sans les réponses « Libre »', () => {
    expect(askedLine('République', '1900', '40', '2330')).toBe('République · 19 h · 40 € · rentrés avant 23 h 30')
    expect(askedLine('Nation', 'maintenant', 'tous', 'libre')).toBe('Nation · maintenant')
    expect(askedLine('Nation', '1930', 'gratuit', 'libre')).toBe('Nation · 19 h 30 · gratuit')
    expect(leaveLabel('2000')).toBe('20 h')
  })
  it('écrit le prix à plusieurs en court, sans couper « à 2 »', () => {
    const plain = (s: string | null) => s?.replaceAll('\u00a0', ' ')
    const e = ev({ priceMin: 1450, priceMax: 3000 })
    expect(plain(priceForPeople(e, 2, true))).toBe('dès 14,50 €, 29 € à 2')
    expect(priceForPeople(e, 2, true)).toContain('à\u00a02')
    expect(priceForPeople(e, 1, true)).toBeNull()
    expect(priceForPeople(ev({ priceStatus: 'free', isFree: true, priceMin: 0, priceMax: 0 }), 3, true)).toBeNull()
  })
  it('« Changer celle-ci » ne touche pas aux autres, et repart du début quand tout a été vu', () => {
    const pool = rank([ev({ cat: 'concerts' }), ev({ cat: 'theatre' }), ev({ cat: 'danse' }), ev({ cat: 'spectacles' })])
    const shown = pickThree(pool)
    const seen = shown.map((c) => c.event.id)
    const one = changeOne(pool, shown, seen, 1)!
    expect([one.shown[0], one.shown[2]]).toEqual([shown[0], shown[2]])
    expect(seen).not.toContain(one.shown[1].event.id)
    // La quatrième a été vue : on reprend celle qu'on avait écartée d'abord.
    const two = changeOne(pool, one.shown, one.seen, 1)!
    expect(two.shown[1].event.id).toBe(shown[1].event.id)
    // Rien d'autre à montrer.
    expect(changeOne(shown, shown, seen, 0)).toBeNull()
  })
})
