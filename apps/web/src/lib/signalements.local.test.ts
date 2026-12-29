/** Signalements, sorties relues et compteurs sur une base locale. Sans TEST_DATABASE_URL locale : ignoré. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL ?? ''
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url)
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, revalidatePath: () => {} }))

const at = (h: string) => new Date(`2027-02-01T${h}:00+01:00`)

describe.skipIf(!local)('signalements et sorties relues, base locale', () => {
  let m: typeof import('@sortir/db')
  let reports: typeof import('./reports-server')
  let evening: typeof import('./verified-tonight-server')
  let orm: typeof import('drizzle-orm')
  const made: string[] = []
  const event = async (slug: string, more: object = {}) => {
    const [r] = await m.db.insert(m.events).values({ title: `Essai ${slug}`, slug: `essai-signal-${slug}`, startDate: at('20:00'), timeKnown: true, priceMin: 1500, priceMax: 1500, priceStatus: 'paid', bookingUrl: 'https://exemple.test/x', source: 'test_signal', sourceId: slug, ...more }).returning()
    made.push(r.id)
    return r.id
  }
  const row = async (id: string) => (await m.db.select().from(m.events).where(orm.eq(m.events.id, id)))[0]
  const flag = (enabled: boolean) => m.db.update(m.appFlags).set({ enabled }).where(orm.eq(m.appFlags.key, 'sorties_verifiees'))

  beforeAll(async () => {
    process.env.DATABASE_URL = url
    ;[m, reports, evening, orm] = await Promise.all([import('@sortir/db'), import('./reports-server'), import('./verified-tonight-server'), import('drizzle-orm')])
    await flag(false)
  })
  afterAll(async () => {
    await flag(false)
    if (made.length) await m.db.delete(m.events).where(orm.inArray(m.events.id, made))
  })

  it('dix « complet » laissent la fiche en vente, et la mettent dans le contrôle', async () => {
    const id = await event('complet')
    const before = await row(id)
    const now = new Date('2027-01-31T12:00:00Z')
    for (let i = 0; i < 10; i++) expect(await reports.saveReport(id, 'soldout', `appareil-${i}`, now)).toBe('ok')
    expect(await reports.saveReport(id, 'soldout', 'appareil-0', now)).toBe('ok') // le même appareil ne compte pas deux fois
    expect(await row(id)).toEqual(before)
    expect(await reports.openReports([id])).toMatchObject([{ kind: 'soldout', n: 10 }])
    // « C'est juste » : silence, jusqu'à un nouveau signalement.
    await m.db.insert(m.catalogChecks).values({ eventId: id, motif: 'report', seen: 'x', checkedAt: new Date('2027-01-31T13:00:00Z') })
    expect(await reports.openReports([id])).toEqual([])
    await reports.saveReport(id, 'price', 'appareil-11', new Date('2027-01-31T14:00:00Z'))
    expect(await reports.openReports([id])).toMatchObject([{ kind: 'price', n: 1 }])
  })

  it('limite un appareil à dix signalements par jour et refuse une sortie passée', async () => {
    const now = new Date('2027-01-31T12:00:00Z')
    const ids = await Promise.all(Array.from({ length: 3 }, (_, i) => event(`limite-${i}`)))
    const asked = ids.flatMap((id) => (['soldout', 'date', 'venue', 'price'] as const).map((k) => [id, k] as const))
    const got: string[] = []
    for (const [id, k] of asked) got.push(await reports.saveReport(id, k, 'un-seul', now))
    expect(got.filter((r) => r === 'ok')).toHaveLength(reports.REPORTS_PER_DAY)
    expect(got.slice(-2)).toEqual(['limit', 'limit'])
    expect(await reports.saveReport(ids[0], 'date', 'autre', new Date('2027-03-01T12:00:00Z'))).toBe('gone')
  })

  it('n’affiche que ce qui est relu à temps, trois au plus, et rien si l’interrupteur est éteint', async () => {
    const [a, b, c, d, sansPrix] = await Promise.all([event('a'), event('b', { startDate: at('21:00') }), event('c'), event('d'), event('e', { priceStatus: 'unknown', priceMin: 0 })])
    expect(await evening.saveEveningCheck(a, at('17:58'))).toBe('closed')
    expect(await evening.saveEveningCheck(d, at('18:31'))).toBe('closed')
    expect(await evening.saveEveningCheck(sansPrix, at('18:03'))).toBe('gone')
    expect(await Promise.all([a, b, c].map((id) => evening.saveEveningCheck(id, at('18:04'))))).toEqual(['ok', 'ok', 'ok'])
    expect(await evening.saveEveningCheck(d, at('18:10'))).toBe('full')
    expect(await evening.verifiedTonight(at('18:40'))).toEqual([])
    await flag(true)
    const ids = async (h: string) => (await evening.verifiedTonight(at(h))).map((v) => v.event.id)
    expect(new Set(await ids('18:40'))).toEqual(new Set([a, b, c]))
    await m.db.update(m.events).set({ priceMin: 1900, priceMax: 1900 }).where(orm.eq(m.events.id, a)) // le prix bouge après la relecture
    expect(new Set(await ids('18:45'))).toEqual(new Set([b, c]))
    await evening.rateEveningCheck(c, false, at('19:00'))
    expect(await ids('19:05')).toEqual([b])
    expect(await ids('21:05')).toEqual([])
    const page = await evening.eveningControl([], at('19:05'))
    expect(page).toMatchObject({ on: true, open: false, rating: true, past: [{ day: '2027-02-01', shown: 3, minutes: 0, wrong: 1 }], stop: null })
  })
})
