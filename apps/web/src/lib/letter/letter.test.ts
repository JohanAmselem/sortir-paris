import { INTENT_RULES } from '../events/taxonomy'
import { describe, expect, it } from 'vitest'
import type { CardEvent } from '../events/types'
import { EMPTY_TASTES, type Tastes } from '../tastes'
import { composeLetter, fitsBudget, letterEvents, neighbourZones, pickWidening, poolKeys, type LetterPools } from './compose'
import { letterSubject, renderLetter, shortTitle } from './render'
import { isLetterTime, issueOf, letterWindows, nextLetterDate } from './schedule'

const NOW = new Date('2026-12-24T10:00:00Z') // jeudi, 11 h à Paris
let n = 0
function ev(over: Partial<CardEvent> & { cat?: string; arr?: string; days?: number } = {}): CardEvent {
  const id = over.id ?? `e${++n}`
  const { cat = 'concerts', arr = '11e', days = 1, ...rest } = over
  return {
    id, slug: id, title: `Sortie ${id}`, imageUrl: `https://files.offi.fr/${id}.jpg`, startDate: new Date(NOW.getTime() + days * 86400_000).toISOString(), endDate: null,
    timeKnown: true, priceMin: 1500, priceMax: 1500, priceStatus: 'paid', isFree: false,
    category: { slug: cat, name: cat, icon: null }, venue: { name: `Salle ${id}`, slug: `salle-${id}`, arrondissement: arr, city: 'Paris' }, ...rest,
  } as unknown as CardEvent
}
const many = (k: number, over: Parameters<typeof ev>[0] = {}) => Array.from({ length: k }, () => ev(over))
const pools = (week: Record<string, CardEvent[]>, more: Partial<Record<'month' | 'year' | 'ending', Record<string, CardEvent[]>>> = {}): LetterPools => ({
  week: { lists: week }, month: { lists: more.month ?? {} }, year: { lists: more.year ?? {} }, ending: { lists: more.ending ?? {} },
})
const taste = (t: Partial<Tastes>): Tastes => ({ ...EMPTY_TASTES, ...t })

describe('choix des sorties', () => {
  it('ne répète jamais une sortie déjà envoyée, ni le même titre deux fois', () => {
    const old = ev()
    const twin = ev({ title: 'Même Spectacle !' })
    const twin2 = ev({ title: 'même spectacle' })
    const c = composeLetter(pools({ 'cat:concerts': [old, twin, twin2, ...many(3)] }), taste({ categories: ['concerts'] }), { sentIds: [old.id] })
    const ids = letterEvents(c).map((e) => e.id)
    expect(ids).not.toContain(old.id)
    expect(ids.filter((i) => i === twin.id || i === twin2.id)).toHaveLength(1)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('équilibre les goûts, même quand une catégorie est dix fois plus fournie', () => {
    const c = composeLetter(pools({ 'cat:concerts': many(50), 'cat:expos': many(4, { cat: 'expos' }) }), taste({ categories: ['concerts', 'expos'] }))
    expect(c.week).toHaveLength(8)
    expect(c.week.filter((e) => e.category?.slug === 'expos')).toHaveLength(4)
  })

  it('un seul goût remplit quand même la semaine', () => {
    expect(composeLetter(pools({ 'cat:concerts': many(20) }), taste({ categories: ['concerts'] })).week).toHaveLength(8)
  })

  it('jamais plus de deux sorties du même lieu', () => {
    const venue = { name: 'X', slug: 'x', arrondissement: '11e', city: 'Paris' } as CardEvent['venue']
    const c = composeLetter(pools({ 'cat:concerts': [...many(10, { venue }), ...many(2)] }), taste({ categories: ['concerts'] }))
    expect(c.week.filter((e) => e.venue?.slug === 'x')).toHaveLength(2)
  })

  it('élargit aux quartiers voisins, puis à Paris, et le signale', () => {
    const t = taste({ categories: ['concerts'], zones: ['11e'] })
    const run = (list: CardEvent[]) => pickWidening({ lists: { 'cat:concerts': list } }, poolKeys(t), t, 6, { max: 8, taken: new Set() })
    expect(run(many(9)).reach).toBe('zone')
    const near = run([...many(3), ...many(4, { arr: '12e' }), ...many(5, { arr: '16e' })])
    expect(near.reach).toBe('near')
    expect(near.events.every((e) => e.venue?.arrondissement !== '16e')).toBe(true)
    expect(run([...many(2), ...many(9, { arr: '16e' })]).reach).toBe('paris')
    expect(neighbourZones(['1er'])).toContain('2e')
  })

  it('respecte le budget : un prix inconnu ne passe pas pour « moins de 20 € »', () => {
    expect(fitsBudget(ev({ priceStatus: 'unknown', priceMin: 0, priceMax: 0 }), taste({ budget: '20' }))).toBe(false)
    expect(fitsBudget(ev({ priceMin: 2500, priceMax: 4000 }), taste({ budget: '20' }))).toBe(false)
    expect(fitsBudget(ev({ priceStatus: 'free', isFree: true, priceMin: 0, priceMax: 0 }), taste({ budget: 'free' }))).toBe(true)
  })

  it('les styles remplacent la liste générale des concerts', () => {
    expect(poolKeys(taste({ categories: ['concerts', 'expos'], genres: ['jazz'] }))).toEqual(['cat:expos', 'genre:jazz'])
    expect(poolKeys(taste({ family: true }))).toEqual(['family'])
    expect(poolKeys(EMPTY_TASTES).length).toBeGreaterThan(5)
  })

  it('« Pour changer » vient d’une catégorie qu’on n’a pas choisie', () => {
    const c = composeLetter(pools({ 'cat:concerts': many(9), 'cat:expos': many(2, { cat: 'expos' }) }), taste({ categories: ['concerts'] }))
    expect(c.discovery?.category?.slug).toBe('expos')
  })
})

describe('rendu', () => {
  const links = { absoluteUrl: (p: string) => `https://www.panameclub.fr${p}`, manageUrl: 'https://www.panameclub.fr/newsletter/gerer?token=abc', allUrl: 'https://www.panameclub.fr/agenda?when=week' }
  const t = taste({ categories: ['concerts'], zones: ['11e'] })
  const content = composeLetter(
    pools({ 'cat:concerts': [ev({ title: 'Jazz <script>alert(1)</script> & Co', days: 2 }), ...many(9)] }, { month: { 'cat:concerts': many(6, { days: 12 }) }, year: { 'cat:concerts': many(4, { days: 90 }) } }),
    t
  )
  const mail = renderLetter(content, t, links, NOW)

  it('échappe les titres et reste sous 100 Ko', () => {
    expect(mail.html).not.toContain('<script>')
    expect(mail.html).toContain('&lt;script&gt;')
    expect(Buffer.byteLength(mail.html)).toBeLessThan(100_000)
  })

  it('porte les quatre liens de réglage, en HTML et en texte, sans pixel ni lien suivi', () => {
    for (const a of ['gouts', 'moins', 'pause', 'stop']) {
      expect(mail.html).toContain(`action=${a}`)
      expect(mail.text).toContain(`action=${a}`)
    }
    expect(mail.html).not.toMatch(/width="1"|utm_|tracking/)
    expect(mail.html).toContain('prefers-color-scheme:dark')
  })

  it('un objet concret, avec le reste compté juste', () => {
    const s = letterSubject(content, NOW)
    // La sortie la mieux classée ouvre l'objet, pas la première dans le temps.
    expect(s.startsWith('Jazz')).toBe(true)
    expect(s).toContain('samedi')
    expect(s).toContain(`et ${letterEvents(content).length - 2} autres idées`)
    expect(shortTitle('Picasso, les années de guerre : une rétrospective au musée')).toBe('Picasso, les années de guerre')
    expect(shortTitle('Aa'.repeat(10) + ' ' + 'Bb'.repeat(15))).toBe('Aa'.repeat(10) + '…')
    expect(shortTitle('Le concert de Noël « Christmas par Candlelight » à Pleyel')).toBe('Le concert de Noël…')
    expect(shortTitle('EXPO PHOTOS')).toBe('Expo photos')
    expect(shortTitle('Spectacle : Dans ma paume : premier voyage')).toBe('Dans ma paume')
    expect(shortTitle('NIRO')).toBe('NIRO')
  })
})

describe('ce que la lettre ne doit jamais faire', () => {
  const at = (h: number) => new Date(NOW.getTime() + h * 3600_000).toISOString()
  it('proposer une sortie terminée', () => {
    const over = ev({ cat: 'expos', startDate: at(-500), endDate: at(-12) })
    const c = composeLetter(pools({ 'cat:expos': [over, ...many(6, { cat: 'expos' })] }), taste({ categories: ['expos'] }), { now: NOW })
    expect(letterEvents(c).map((e) => e.id)).not.toContain(over.id)
  })
  it('noyer les sorties datées sous les expositions', () => {
    const run = ev({ cat: 'expos', startDate: at(-500), endDate: at(900) })
    const c = composeLetter(pools({ 'cat:expos': [run, ...many(4, { cat: 'expos' })] }), taste({ categories: ['expos'] }), { now: NOW })
    expect(c.week.at(-1)?.id).toBe(run.id)
  })
  it('prendre l’art contemporain pour une sortie en famille', () => {
    const family = new RegExp(INTENT_RULES['en-famille'].pattern)
    for (const t of ['art contemporain peinture', 'les 20 ans du festival']) expect(family.test(t)).toBe(false)
    for (const t of ['conte de noel', 'un conteur', 'spectacle des 6 ans', 'jeune public']) expect(family.test(t)).toBe(true)
    const film = new RegExp(INTENT_RULES['en-famille'].cinemaPattern!)
    expect(film.test('le corset cine cinema familial famille film seance')).toBe(false)
    expect(film.test('asterix cine cinema comedie enfants familial famille film')).toBe(true)
    expect(film.test('cine-gouter du mercredi')).toBe(true)
  })
})

describe('calendrier', () => {
  it('part le jeudi à 11 h de Paris, été comme hiver', () => {
    expect(isLetterTime(new Date('2026-12-24T09:50:00Z'))).toBe(false)
    expect(isLetterTime(new Date('2026-12-24T10:00:00Z'))).toBe(true)
    expect(isLetterTime(new Date('2026-07-02T09:00:00Z'))).toBe(true)
    expect(isLetterTime(new Date('2026-07-02T12:00:00Z'))).toBe(false)
    expect(isLetterTime(new Date('2026-12-25T10:00:00Z'))).toBe(false)
  })
  it('numéro, périodes sans trou, prochaine date', () => {
    expect(issueOf(NOW)).toBe('2026-12-24')
    expect(issueOf(new Date('2026-12-25T10:00:00Z'))).toBe('2026-12-31')
    expect(letterWindows(NOW)).toEqual({ week: '2026-12-24..2026-12-30', month: '2026-12-31..2027-01-27', year: '2027-01-28..2027-12-24' })
    expect(nextLetterDate(NOW).toISOString()).toBe('2026-12-31T10:00:00.000Z')
  })
})
