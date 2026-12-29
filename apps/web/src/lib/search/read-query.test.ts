import { describe, expect, it } from 'vitest'
import { hourFromParam, hourLabel, hourToParam, readQuery } from './read-query'
import { correctTypo } from './typos'
import { searchTokens, tokenMatch, tooShort } from './tokens'
import { buildEventParams, parseEventParams } from '../events/params'

// Lundi 28 décembre 2026, 18 h 45 à Paris.
const NOW = new Date('2026-12-28T17:45:00Z')
const read = (q: string) => parseEventParams({ q }, NOW, { readDates: true })

describe('prix et arrondissement écrits en toutes lettres (RCH-002)', () => {
  const cases: Array<[string, object]> = [
    ['théâtre 11e moins de 20 euros', { categories: ['theatre'], arrondissements: ['11e'], maxPrice: 20, q: null }],
    ['concert jazz moins de 15 €', { categories: ['concerts'], maxPrice: 15, q: 'jazz' }],
    ['expo gratuite dans le 3e', { categories: ['expos'], free: true, arrondissements: ['3e'], q: null }],
    ['théâtre paris 11', { categories: ['theatre'], arrondissements: ['11e'], q: null }],
    ['75018', { arrondissements: ['18e'], q: null }],
    ['concerts 11e et 12e', { categories: ['concerts'], arrondissements: ['11e', '12e'], q: null }],
    ['humour 20 euros maximum', { topics: ['humour'], maxPrice: 20, q: null }],
    ['jazz pas cher', { maxPrice: 15, q: 'jazz' }],
    ['max 30€ danse', { categories: ['danse'], maxPrice: 30, q: null }],
    ['expo 1er arrondissement', { categories: ['expos'], arrondissements: ['1er'], q: null }],
    ['humour dans le 9e samedi', { topics: ['humour'], arrondissements: ['9e'], when: '2027-01-02', q: null }],
    ['jusqu’à 10 euros ce soir', { maxPrice: 10, when: 'tonight', q: null }],
  ]
  it.each(cases)('%s', (q, expected) => {
    expect(read(q)).toMatchObject(expected)
  })

  it('laisse les titres tranquilles', () => {
    for (const q of ['3e symphonie de Mahler', 'La 7e nuit', '15e festival du film', '13 à table', 'Les 39 marches', 'Un dimanche à Kigali', 'Vacances à Rome', 'Paris est une fête']) {
      expect(readQuery(q).found, q).toBe(false)
    }
    expect(read('concert 1er mars')).toMatchObject({ when: '2027-03-01', arrondissements: [], q: null })
  })

  it('les filtres choisis l’emportent sur ceux du texte', () => {
    expect(parseEventParams({ q: 'théâtre 11e moins de 20 euros', arr: '9e', max: '50' }, NOW, { readDates: true })).toMatchObject({ arrondissements: ['9e'], maxPrice: 50 })
  })

  it('« raw » et les anciennes listes gardent le texte tel quel', () => {
    expect(parseEventParams({ q: 'théâtre 11e moins de 20 euros', raw: '1' }, NOW, { readDates: true })).toMatchObject({ arrondissements: [], maxPrice: null, q: 'théâtre 11e moins de 20 euros' })
    expect(parseEventParams({ q: 'jazz 11e' }, NOW)).toMatchObject({ arrondissements: [] })
  })
})

describe('heure et station (RCH-003)', () => {
  it('« après 22 h près de Bastille »', () => {
    const q = read('après 22 h près de Bastille')
    expect(q).toMatchObject({ hour: { kind: 'after', minutes: 1320 }, station: 'bastille', when: 'week', weekByDefault: true, q: null })
    expect(q.near).toMatchObject({ radiusKm: 1.5 })
    expect(buildEventParams(q).toString()).toBe('hour=after-2200&pres=bastille')
  })
  const cases: Array<[string, object]> = [
    ['jazz vers 20h30', { hour: { kind: 'around', minutes: 1230 }, q: 'jazz' }],
    ['concert avant 19 heures', { hour: { kind: 'before', minutes: 1140 }, categories: ['concerts'], q: null }],
    ['après minuit samedi', { hour: { kind: 'after', minutes: 0 }, when: '2027-01-02', q: null }],
    ['autour de République ce soir', { station: 'republique', when: 'tonight', q: null }],
    ['humour à Pigalle', { station: 'pigalle', topics: ['humour'], q: null }],
    ['jazz près de gare de lyon', { station: 'gare-de-lyon', q: 'jazz' }],
    ['dimanche près de Nation', { station: 'nation', when: '2027-01-03', q: null }],
  ]
  it.each(cases)('%s', (q, expected) => {
    expect(read(q)).toMatchObject(expected)
  })
  it('« Nation » ou « Opéra » seuls restent des mots', () => {
    expect(read('Opéra')).toMatchObject({ q: 'Opéra' })
    expect(read('Opéra').station).toBeUndefined()
    expect(read('Nation').station).toBeUndefined()
  })
  it('l’adresse relit la même heure', () => {
    for (const h of [{ kind: 'after' as const, minutes: 1320 }, { kind: 'around' as const, minutes: 5 }]) expect(hourFromParam(hourToParam(h))).toEqual(h)
    expect(hourFromParam('after-9999')).toBeNull()
    expect(hourLabel({ kind: 'around', minutes: 1230 })).toBe('vers 20\u00a0h\u00a030')
  })
})

describe('ce qui n’est pas pris en compte est nommé (RCH-007)', () => {
  const cases: Array<[string, string]> = [
    ['enfant 6 ans dimanche', '6 ans'],
    ['spectacle pour enfants de 3 à 6 ans', '3 à 6 ans'],
    ['bébé 18 mois', '18 mois'],
    ['restaurant pour 4 personnes', '4 personnes'],
    ['concert à 20 h', 'à 20 h'],
    ['jazz près de moi', 'près de moi'],
    ['concert près de la Cigale', 'près de la'],
    ['M', 'M'],
    ['de', 'de'],
    ['jazz deux places', 'deux places'],
  ]
  it.each(cases)('%s → « %s »', (q, ignored) => {
    expect(read(q).ignored?.map((i) => i.text)).toContain(ignored)
  })
  it('« enfant 6 ans dimanche » : le jour et la famille sont compris', () => {
    expect(read('enfant 6 ans dimanche')).toMatchObject({ when: '2027-01-03', intents: ['en-famille'], q: null })
  })
  it('rien à dire sur une recherche normale', () => {
    for (const q of ['jazz samedi', 'Angèle', 'théâtre de la ville', 'l’avare', 'DJ']) expect(read(q).ignored, q).toBeUndefined()
  })
})

describe('mots courts (RCH-004)', () => {
  it('deux lettres comptent, en mot entier ; une seule est ignorée', () => {
    expect(searchTokens('DJ')).toEqual(['dj'])
    expect(tokenMatch('dj')).toEqual({ op: '~', pattern: '\\mdj\\M' })
    expect(tokenMatch('38').pattern).toBe('\\m38(?![0-9])')
    expect(searchTokens('un de M')).toEqual([])
    expect(tooShort('M Pokora')).toEqual(['M'])
    expect(tooShort('à l’affiche')).toEqual([])
    expect(tokenMatch('metal')).toEqual({ op: '~', pattern: '\\mmetal\\M' })
    expect(tokenMatch('angele')).toEqual({ op: 'like', pattern: '%angele%' })
  })
})

describe('fautes de frappe (RCH-006)', () => {
  const typos: Array<[string, string]> = [
    ['consert', 'concert'], ['concerr', 'concert'], ['conecrt', 'concert'], ['teatre', 'théâtre'], ['théatr', 'théâtre'],
    ['expozition', 'exposition'], ['spectacel', 'spectacle'], ['umour', 'humour'], ['jaz', 'jazz'], ['jass', 'jazz'],
    ['tekno', 'techno'], ['electo', 'electro'], ['regae', 'reggae'], ['clasique', 'classique'], ['opra', 'opéra'],
    ['festval', 'festival'], ['cirqe', 'cirque'], ['cabarret', 'cabaret'], ['atelie', 'atelier'], ['cinama', 'cinéma'],
  ]
  it.each(typos)('%s → %s', (from, to) => {
    expect(correctTypo(from)?.to).toBe(to)
  })
  it('ne corrige ni un nom, ni un mot juste', () => {
    for (const q of ['Ilyes Djadal', 'Angèle', 'Orelsan', 'Soprano', 'Stromae', 'Damso', 'Aya Nakamura', 'concert', 'U2', 'Hoshi', 'Slimane', 'Zaho', 'Barbara', 'Juliette']) {
      expect(correctTypo(q), q).toBeNull()
    }
  })
  it('garde le reste de la phrase', () => {
    expect(correctTypo('consert samedi')).toEqual({ from: 'consert', to: 'concert', q: 'concert samedi' })
  })
})

describe('la date écrite en entier (RCH-001)', () => {
  const days = ['lundi 4', 'mardi 5', 'mercredi 6', 'jeudi 7', 'vendredi 8', 'samedi 2', 'dimanche 3']
  it.each(days)('« jazz %s janvier » = la date seule', (day) => {
    const n = day.split(' ')[1]
    expect(read(`jazz ${day} janvier`)).toMatchObject({ when: `2027-01-0${n}`, q: 'jazz' })
  })
  it('un titre qui contient un jour reste cherché', () => {
    expect(read('Apéro du jeudi')).toMatchObject({ when: null, q: 'Apéro du jeudi' })
  })
})
