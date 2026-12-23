import { describe, expect, it } from 'vitest'
import { alertSubject, DEFAULT_ALERT_SETTINGS, renderAlertEmail, selectItems, type AlertItem, type AlertKind } from './alerts'
import { searchSince } from './alerts-collect'
import { leaders, tallyPoll } from './poll-tally'
import { mergeOutings, pastToAsk } from './outings'
import { searchToSave } from './saved-search'
import type { CardEvent } from './events/types'

describe('choix à plusieurs', () => {
  const replies = [
    { name: 'Ana', answers: { a: 'no', b: 'yes', c: 'maybe' } },
    { name: 'Léo', answers: { a: 'yes', b: 'yes', c: 'maybe' } },
  ] as const
  it('classe et garde le deuxième choix', () => {
    const t = tallyPoll(['a', 'b', 'c'], replies.map((r) => ({ name: r.name, answers: { ...r.answers } })))
    expect(t.map((x) => x.id)).toEqual(['b', 'a', 'c'])
    expect(leaders(t)).toEqual({ first: 'b', second: 'a' })
  })
  it('ne désigne rien sans aucun oui', () => {
    expect(leaders(tallyPoll(['a', 'b'], []))).toEqual({ first: null, second: null })
    expect(leaders(tallyPoll(['a', 'b'], [{ name: 'Ana', answers: { a: 'maybe', b: 'no' } }]))).toEqual({ first: null, second: null })
  })
})

describe('recherche suivie', () => {
  it('garde les filtres, pas la date ni la position', () => {
    const s = searchToSave('q=jazz&max=20&when=tonight&lat=48.86&lng=2.35&xcat=cinema')!
    expect(s.params).toContain('max=20')
    expect(s.params).not.toMatch(/when|lat|lng|xcat/)
    expect(s).toEqual({ params: 'max=20&q=jazz', label: '« jazz », moins de 20 €' })
  })
  it('se relit à l’identique', () => {
    for (const p of ['q=jazz&max=20', 'cat=expos&free=1', 'cat=concerts&genre=rock', 'q=orelsan', 'mood=en-famille&arr=11e']) {
      const s = searchToSave(p)!
      expect(searchToSave(s.params)).toEqual(s)
    }
  })
  it('refuse une recherche trop large', () => {
    for (const p of ['', 'when=tonight', 'cat=concerts', 'free=1', 'when=2027-03&cat=expos']) expect(searchToSave(p)).toBeNull()
  })
  it('prévient une fois par jour au plus, et regarde sept jours en arrière au plus', () => {
    const now = new Date('2026-12-23T10:00:00Z')
    const h = (n: number) => new Date(now.getTime() - n * 3600_000)
    expect(searchSince({ createdAt: h(5), lastSentAt: null }, now)).toEqual(h(5))
    expect(searchSince({ createdAt: h(900), lastSentAt: h(10) }, now)).toBeNull()
    expect(searchSince({ createdAt: h(900), lastSentAt: h(24) }, now)).toEqual(h(24))
    expect(searchSince({ createdAt: h(900), lastSentAt: null }, now)).toEqual(h(168))
  })
})

describe('alertes ajoutées', () => {
  const now = new Date('2026-12-23T10:00:00Z')
  const item = (kind: AlertKind, id: string = kind, artist: string | null = null): AlertItem => ({
    kind,
    artist,
    event: { id, slug: id, title: `Titre ${id}`, startDate: '2026-12-28T19:00:00Z', endDate: '2026-12-27T17:00:00Z', timeKnown: true, venueName: 'Lieu', bookingUrl: null, onSaleAt: null },
  })
  it('ne dit pas deux fois la même sortie', () => {
    expect(selectItems([item('search', 'x', 'Jazz'), item('new_date', 'x', 'Avishai')], DEFAULT_ALERT_SETTINGS).map((i) => i.kind)).toEqual(['new_date'])
    // Nouvelle date coupée : la recherche la garde.
    expect(selectItems([item('search', 'x', 'Jazz'), item('new_date', 'x', 'Avishai')], { ...DEFAULT_ALERT_SETTINGS, notifyNewDate: false }).map((i) => i.kind)).toEqual(['search'])
  })
  it('respecte les réglages', () => {
    expect(selectItems([item('search'), item('ending')], { ...DEFAULT_ALERT_SETTINGS, notifySearch: false, notifyEnding: false })).toEqual([])
  })
  it('écrit des mots justes', () => {
    expect(alertSubject([item('ending')])).toBe('Bientôt fini : Titre ending')
    expect(alertSubject([item('search', 's', 'Jazz')])).toBe('Jazz : Titre s')
    const links = { absoluteUrl: (p: string) => `https://x${p}`, unsubscribeUrl: 'https://x/u', settingsUrl: 'https://x/s' }
    const mail = renderAlertEmail([item('ending'), item('search', 's', 'Jazz')], links, now)
    expect(mail.subject).toBe('Paname Club : 1 expo bientôt finie, 1 sortie pour tes recherches')
    expect(mail.text).toMatch(/Jusqu’au .*27 décembre/)
    expect(mail.text).toContain('tu as demandé ces alertes')
    expect(renderAlertEmail([item('new_date', 'n', 'Orelsan')], links, now).text).toContain('tu suis ces artistes')
  })
})

describe('« Tu y es allé ? »', () => {
  it('ne demande que pour les trois dernières semaines', () => {
    const e = (id: string, d: string) => ({ id, slug: id, title: id, startDate: d, endDate: null, timeKnown: true }) as CardEvent
    const past = mergeOutings([e('vieux', '2026-11-01T19:00:00Z'), e('hier', '2026-12-22T19:00:00Z'), e('lundi', '2026-12-21T19:00:00Z')], [])
    expect(pastToAsk(past, new Date('2026-12-23T10:00:00Z')).map((o) => o.event.id)).toEqual(['hier', 'lundi'])
  })
})
