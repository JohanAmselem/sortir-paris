/** La lecture des membres sur une base locale, avec des personnes inventées. Sans TEST_DATABASE_URL locale : ignoré. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const url = process.env.TEST_DATABASE_URL ?? ''
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url)
vi.mock('server-only', () => ({}))

describe.skipIf(!local)('membres, base locale', () => {
  let m: typeof import('@sortir/db')
  let orm: typeof import('drizzle-orm')
  let data: typeof import('./data')
  const clean = async () => {
    await m.db.delete(m.newsletterSubscribers).where(orm.like(m.newsletterSubscribers.email, '%@membres.test'))
    await m.db.delete(m.users).where(orm.like(m.users.email, '%@membres.test'))
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = url
    ;[m, orm, data] = await Promise.all([import('@sortir/db'), import('drizzle-orm'), import('./data')])
    await clean()
  })
  afterAll(() => clean())

  it('les plus récents d’abord, avec ce que chacun a gardé, et le même total que le tableau de bord', async () => {
    const [{ n: before }] = await m.db.select({ n: orm.sql<number>`count(*)::int` }).from(m.users)
    const [lea, max] = await m.db.insert(m.users).values([
      { email: 'lea@membres.test', name: 'Léa Martin', createdAt: new Date('2027-01-02T10:00:00Z') },
      { email: 'max@membres.test', name: null, createdAt: new Date('2027-01-03T10:00:00Z') },
    ]).returning()
    const [event] = await m.db.select({ id: m.events.id }).from(m.events).limit(1)
    await m.db.insert(m.userSaves).values({ userId: lea.id, eventId: event.id })
    await m.db.insert(m.userViews).values({ userId: lea.id, eventId: event.id, viewedAt: new Date('2027-01-04T10:00:00Z') })
    await m.db.insert(m.userFollows).values({ userId: lea.id, kind: 'artist', term: 'gael faye', label: 'Gaël Faye' })
    await m.db.insert(m.newsletterSubscribers).values([
      { email: 'LEA@membres.test', confirmed: true },
      { email: 'max@membres.test', confirmed: true, unsubscribed: true },
    ])
    const { total, members } = await data.loadMembers()
    expect(total).toBe(before + 2)
    const mine = members.filter((x) => x.email.endsWith('@membres.test'))
    expect(mine.map((x) => x.id)).toEqual([max.id, lea.id])
    expect(mine[1]).toMatchObject({ seenAt: '2027-01-04T10:00:00.000Z', saved: 1, follows: 1, letter: true })
    expect(mine[0]).toMatchObject({ seenAt: null, saved: 0, follows: 0, letter: false })
  })
})
