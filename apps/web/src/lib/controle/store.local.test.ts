/** Gestes de la page de contrôle sur une base locale. Sans TEST_DATABASE_URL locale : ignoré. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL ?? ''
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url)
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn }))

describe.skipIf(!local)('contrôle du catalogue, base locale', () => {
  let m: typeof import('@sortir/db')
  let store: typeof import('./store')
  let orm: typeof import('drizzle-orm')
  const made = { events: [] as string[], venues: [] as string[] }
  const event = async (slug: string, more: object = {}) => {
    const [r] = await m.db.insert(m.events).values({ title: `Essai ${slug}`, slug: `essai-controle-${slug}`, startDate: new Date('2027-02-01T19:00:00Z'), priceMin: 2000, priceMax: 2000, priceStatus: 'paid', source: 'test_controle_site', sourceId: slug, ...more }).returning()
    made.events.push(r.id)
    return r.id
  }
  const read = async (id: string) => (await m.db.select().from(m.events).where(orm.eq(m.events.id, id)))[0]
  const pair = async (kind: 'event' | 'venue', x: string, y: string) => {
    const [a, b] = [x, y].sort()
    await m.db.insert(m.catalogPairs).values({ kind, a, b, score: 1 })
    return [a, b] as const
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url
    ;[m, store, orm] = await Promise.all([import('@sortir/db'), import('./store'), import('drizzle-orm')])
  })
  afterAll(async () => {
    const { inArray, or } = orm
    const all = [...made.events, ...made.venues]
    await m.db.delete(m.catalogPairs).where(or(inArray(m.catalogPairs.a, all), inArray(m.catalogPairs.b, all)))
    await m.db.delete(m.catalogTitles).where(orm.like(m.catalogTitles.title, 'Essai %'))
    await m.db.delete(m.events).where(inArray(m.events.id, made.events))
    if (made.venues.length) await m.db.delete(m.venues).where(inArray(m.venues.id, made.venues))
  })

  it('garde un prix corrigé, note le changement de la source, puis le rend', async () => {
    const id = await event('prix')
    await store.saveCorrection({ event: id }, 'price', { value: { price_min: 3500, price_max: 3500, price_status: 'paid', is_free: false }, watched: ['price_min', 'price_max', 'price_status'] }, 'vu sur place')
    expect(await read(id)).toMatchObject({ priceMin: 3500, priceChangedAt: null })
    await m.db.update(m.events).set({ priceMin: 4200, priceMax: 4200 }).where(orm.eq(m.events.id, id)) // la source change d'avis
    expect((await read(id)).priceMin).toBe(3500)
    const [c] = await m.db.select().from(m.catalogCorrections).where(orm.eq(m.catalogCorrections.eventId, id))
    expect(c).toMatchObject({ sourceValue: { price_min: 2000 }, sourceNow: { price_min: 4200 }, reason: 'vu sur place' })
    expect(await store.liftCorrection(c.id)).toBe(true)
    expect(await store.liftCorrection(c.id)).toBe(false)
    expect(await read(id)).toMatchObject({ priceMin: 4200, priceChangedAt: null })
  })

  it('corriger deux fois garde ce que disait la source la première fois', async () => {
    const id = await event('titre')
    for (const title of ['Une faute', 'Le bon titre']) await store.saveCorrection({ event: id }, 'title', { value: { title }, watched: ['title'] }, 'faute')
    const live = await m.db.select().from(m.catalogCorrections).where(orm.and(orm.eq(m.catalogCorrections.eventId, id), orm.isNull(m.catalogCorrections.liftedAt)))
    expect(live).toHaveLength(1)
    expect(live[0].sourceValue).toEqual({ title: 'Essai titre' })
    await store.liftCorrection(live[0].id)
    expect((await read(id)).title).toBe('Essai titre')
  })

  it('masque une fiche malgré l’import, et la remet en ligne', async () => {
    const id = await event('masque')
    await store.saveCorrection({ event: id }, 'state', { value: { status: 'draft' }, watched: ['status'] }, 'à vérifier')
    await m.db.update(m.events).set({ status: 'active' }).where(orm.eq(m.events.id, id))
    expect((await read(id)).status).toBe('draft')
    const [c] = await m.db.select().from(m.catalogCorrections).where(orm.eq(m.catalogCorrections.eventId, id))
    await store.liftCorrection(c.id)
    expect((await read(id)).status).toBe('active')
  })

  it('« complet » vérifié à la main reste signé et daté', async () => {
    const id = await event('complet')
    await store.saveCorrection({ event: id }, 'state', { value: { ticket_shown: 'sold_out' }, watched: ['ticket_shown'] }, 'vu au guichet')
    await m.db.update(m.events).set({ ticketShown: 'unknown', ticketShownAt: null, ticketShownSource: null }).where(orm.eq(m.events.id, id))
    expect(await read(id)).toMatchObject({ ticketShown: 'sold_out', ticketShownSource: 'hand', ticketShownAt: expect.any(Date) })
  })

  it('réunit deux fiches et les sépare à l’identique', async () => {
    const [x, y, z] = [await event('a'), await event('b'), await event('c')]
    await m.db.update(m.events).set({ canonicalEventId: y }).where(orm.eq(m.events.id, z)) // z suivait déjà y
    const [a, b] = await pair('event', x, y)
    expect(await store.mergePair('event', a, b, z)).toBe(false)
    expect(await store.mergePair('event', a, b, x)).toBe(true)
    expect([(await read(y)).canonicalEventId, (await read(z)).canonicalEventId]).toEqual([x, x])
    expect(await store.mergePair('event', a, b, x)).toBe(false)
    expect(await store.splitPair('event', a, b)).toBe(true)
    expect([(await read(x)).canonicalEventId, (await read(y)).canonicalEventId, (await read(z)).canonicalEventId]).toEqual([null, null, y])
    const [p] = await m.db.select().from(m.catalogPairs).where(orm.and(orm.eq(m.catalogPairs.a, a), orm.eq(m.catalogPairs.b, b)))
    expect(p).toMatchObject({ decision: 'two', kept: null, moved: [], undoneAt: expect.any(Date) })
  })

  it('réunit deux lieux avec leur programme, puis le rend', async () => {
    const vs = await m.db.insert(m.venues).values([{ name: 'Essai salle', slug: 'essai-controle-salle' }, { name: 'Essai salle bis', slug: 'essai-controle-salle-bis' }]).returning({ id: m.venues.id })
    made.venues.push(...vs.map((v) => v.id))
    const [v1, v2] = made.venues
    const id = await event('lieu', { venueId: v2 })
    const [a, b] = await pair('venue', v1, v2)
    expect(await store.mergePair('venue', a, b, v1)).toBe(true)
    expect((await read(id)).venueId).toBe(v1)
    expect(await store.splitPair('venue', a, b)).toBe(true)
    expect((await read(id)).venueId).toBe(v2)
  })

  it('publie un titre court, qui s’efface si le titre change', async () => {
    const title = `Essai ${'très long '.repeat(9)}`.trim()
    const id = await event('long', { title })
    await m.db.insert(m.catalogTitles).values({ title, short: 'Proposé', rule: 'cut' })
    expect((await read(id)).shortTitle).toBeNull()
    await store.reviewTitle(title, 'Essai relu')
    expect((await read(id)).shortTitle).toBe('Essai relu')
    await m.db.update(m.events).set({ title: 'Essai renommé' }).where(orm.eq(m.events.id, id))
    expect((await read(id)).shortTitle).toBeNull()
  })
})
