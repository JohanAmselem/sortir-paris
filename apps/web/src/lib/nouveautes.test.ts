import { createHmac } from 'crypto'
import { describe, expect, it } from 'vitest'
import { agendaState, understoodChips, withoutCinema } from './agenda-view'
import { cronAuthorized } from './cron-auth'
import { parseEventParams } from './events/params'
import type { CardEvent } from './events/types'
import { buildIcs, foldLine } from './ics'
import { verifyResendSignature } from './resend-webhook'
import { isNamed, suggestionItems } from './search-suggestions'
import { cleanTastes, tastesFromParams, tastesToParams } from './tastes'
import { filterVenues } from './venues-list'

const base = { id: 'a1', slug: 'a', title: 'Concert, été; "live"', startDate: '2026-12-26T19:30:00.000Z', endDate: null, timeKnown: true, venue: { name: 'Salle', slug: 's', arrondissement: '11e', city: 'Paris' } } as unknown as CardEvent
const opts = { url: () => 'https://www.panameclub.fr/evenements/a', now: new Date('2026-12-22T10:00:00Z') }

describe('agenda synchronisé', () => {
  it('échappe, date en UTC, gardée = provisoire', () => {
    const ics = buildIcs([{ event: base, going: false }], opts)
    expect(ics).toContain('SUMMARY:Concert\\, été\\; "live" (gardée)')
    expect(ics).toContain('DTSTART:20261226T193000Z')
    expect(ics).toContain('STATUS:TENTATIVE')
    expect(ics.split('\r\n').every((l) => Buffer.byteLength(l) <= 75)).toBe(true)
  })
  it('une expo de trois mois : son dernier jour seulement', () => {
    const ics = buildIcs([{ event: { ...base, startDate: '2026-11-01T09:00:00.000Z', endDate: '2027-01-31T17:00:00.000Z' }, going: true }], opts)
    expect(ics).toContain('DTSTART;VALUE=DATE:20270131')
    expect(ics).toContain('SUMMARY:Dernier jour : ')
  })
  it('coupe les lignes sans casser un accent', () => {
    expect(foldLine('é'.repeat(80)).replace(/\r\n /g, '')).toBe('é'.repeat(80))
  })
})

describe('signature Resend', () => {
  const secret = 'whsec_' + Buffer.from('cle-de-test').toString('base64')
  const now = 1_800_000_000_000
  const sign = (raw: string, ts: string) => 'v1,' + createHmac('sha256', Buffer.from('cle-de-test')).update(`id.${ts}.${raw}`).digest('base64')
  it('accepte la bonne, refuse le reste', () => {
    const ts = String(now / 1000)
    const h = { id: 'id', timestamp: ts, signature: sign('{}', ts) }
    expect(verifyResendSignature('{}', h, secret, now)).toBe(true)
    expect(verifyResendSignature('{"a":1}', h, secret, now)).toBe(false)
    expect(verifyResendSignature('{}', h, secret, now + 10 * 60_000)).toBe(false)
    expect(verifyResendSignature('{}', { ...h, signature: null }, secret, now)).toBe(false)
  })
})

describe('jazz samedi', () => {
  const now = new Date('2026-12-22T10:00:00Z')
  it('deux étiquettes : la date et le mot', () => {
    const q = parseEventParams({ q: 'jazz samedi' }, now, { readDates: true })
    expect(q.impliedCategories).toBe(true)
    const u = { when: q.when ?? null, whenLabel: 'samedi 26 déc.', text: q.q ?? null, categories: q.categories ?? [], free: false, impliedCategories: true }
    const state = agendaState({ q: 'jazz samedi' }, u)
    expect(state.get('cat')).toBeNull()
    expect(understoodChips(u, state, 'jazz samedi').map((c) => c.key)).toEqual(['when', 'q'])
  })
  it('une catégorie écrite reste une étiquette', () => {
    expect(parseEventParams({ q: 'concert jazz' }, now).impliedCategories).toBeUndefined()
  })
})

describe('cinéma à part', () => {
  it('seulement quand rien n’est cherché ni choisi', () => {
    expect(withoutCinema(new URLSearchParams('when=2027-01')).get('xcat')).toBe('cinema')
    for (const p of ['q=dune', 'cat=cinema', 'affiche=1']) expect(withoutCinema(new URLSearchParams(p)).get('xcat')).toBeNull()
  })
})

describe('recherche', () => {
  const s = { venues: [], categories: [], events: [{ title: 'Jazz Meeting', href: '/e', venue: null }] }
  it('les sorties avant les artistes, sauf si c’est bien leur nom', () => {
    expect(suggestionItems([{ key: 'j', name: 'Jazzbois', dates: 1 }], s, 'jazz')[0].kind).toBe('event')
    expect(suggestionItems([{ key: 'a', name: 'Angèle', dates: 1 }], s, 'ang')[0].kind).toBe('artist')
    expect(isNamed('Le Jazz', 'jazz')).toBe(false)
  })
})

describe('goûts', () => {
  it('aller-retour par l’adresse, valeurs inconnues ignorées', () => {
    const t = cleanTastes({ categories: ['concerts', 'x'], genres: ['jazz'], family: true, zones: ['11e', '99e'], budget: '20' })
    expect(t.categories).toEqual(['concerts'])
    expect(tastesFromParams(tastesToParams(t))).toEqual(t)
  })
})

describe('lieux', () => {
  const list = [{ name: 'Théâtre de l’Œuvre', arrondissement: '9e' }, { name: 'MC93', arrondissement: null }]
  it('sans accents, par quartier', () => {
    expect(filterVenues(list, { q: 'oeuvre theatre', arr: null })).toHaveLength(1)
    expect(filterVenues(list, { q: '', arr: 'Hors Paris' })[0].name).toBe('MC93')
  })
})

it('cron : le secret exact, jamais vide', () => {
  expect(cronAuthorized('Bearer s', 's')).toBe(true)
  expect(cronAuthorized('Bearer t', 's')).toBe(false)
  expect(cronAuthorized('Bearer ', '')).toBe(false)
})
