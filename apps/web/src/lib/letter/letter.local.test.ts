/** La lettre au rythme choisi, avec ses lieux et ses artistes, sur une base locale et un envoi simulé. Sans TEST_DATABASE_URL locale : ignoré. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EmailMessage } from '@/lib/email'
import { EMPTY_TASTES } from '@/lib/tastes'

const url = process.env.TEST_DATABASE_URL ?? ''
const local = /@(127\.0\.0\.1|localhost)[:/]/.test(url)
const mails = vi.hoisted(() => [] as EmailMessage[])
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ unstable_cache: (fn: unknown) => fn, revalidatePath: () => {} }))
vi.mock('next/server', async (load) => ({ ...(await load<typeof import('next/server')>()), after: () => {} }))
// Aucun e-mail ne part : on garde ce qui serait parti.
vi.mock('@/lib/email', async (load) => ({
  ...(await load<typeof import('@/lib/email')>()),
  sendMessage: async (m: EmailMessage) => (mails.push(m), { ok: true, id: `essai-${mails.length}` }),
}))

const thursday = (n: number) => new Date(Date.parse('2027-01-07T10:00:00Z') + n * 7 * 86400_000)
const day = (iso: string) => new Date(`${iso}T20:00:00+01:00`)

describe.skipIf(!local)('la lettre, base locale', () => {
  let m: typeof import('@sortir/db')
  let orm: typeof import('drizzle-orm')
  let run: typeof import('./run')
  let store: typeof import('./store')
  let follows: typeof import('./follows')
  let lists: typeof import('./lists')
  const made = { venues: [] as string[], events: [] as string[], logs: [] as string[] }
  const mail = (name: string) => `essai-${name}@lettre.test`

  const venue = async (name: string, more: object = {}) => {
    const [v] = await m.db.insert(m.venues).values({ name, slug: `essai-lettre-${made.venues.length}`, arrondissement: '10e', city: 'Paris', ...more } as typeof m.venues.$inferInsert).returning()
    made.venues.push(v.id)
    return v.id
  }
  const event = async (title: string, startDate: Date, venueId: string, createdAt: Date, artist?: string) => {
    const [c] = await m.db.select().from(m.categories).where(orm.eq(m.categories.slug, 'concerts'))
    const n = made.events.length
    const [e] = await m.db
      .insert(m.events)
      .values({ title, slug: `essai-lettre-${n}`, startDate, timeKnown: true, priceMin: 2000, priceMax: 2000, priceStatus: 'paid', bookingUrl: 'https://exemple.test/x', imageUrl: 'https://exemple.test/x.jpg', source: 'test_lettre', sourceId: String(n), categoryId: c.id, venueId, createdAt, lastSeenAt: new Date() })
      .returning()
    made.events.push(e.id)
    if (artist) await m.db.insert(m.eventArtists).values({ eventId: e.id, artistKey: artist, name: artist })
    return e.id
  }
  const subscriber = async (name: string, more: Partial<typeof m.newsletterSubscribers.$inferInsert>) => {
    const [s] = await m.db.insert(m.newsletterSubscribers).values({ email: mail(name), confirmed: true, confirmedAt: new Date('2027-01-02T10:00:00Z'), categories: ['concerts'], genres: ['jazz'], ...more }).returning()
    return s
  }
  const reload = async (id: string) => (await m.db.select().from(m.newsletterSubscribers).where(orm.eq(m.newsletterSubscribers.id, id)))[0]
  const send = async (n: number) => {
    const now = thursday(n)
    const logs = await m.db.insert(m.ingestionLogs).values(Array.from({ length: 5 }, (_, i) => ({ source: `test_lettre_${i}`, startedAt: now, finishedAt: now, status: 'success' as const }))).returning()
    made.logs.push(...logs.map((l) => l.id))
    mails.length = 0
    return run.runLetter({ dryRun: false, now })
  }
  let club: string

  beforeAll(async () => {
    process.env.DATABASE_URL = url
    process.env.RESEND_API_KEY = 'essai'
    ;[m, orm, run, store, follows, lists] = await Promise.all([import('@sortir/db'), import('drizzle-orm'), import('./run'), import('./store'), import('./follows'), import('./lists')])
    club = await venue('Essai Club')
    for (let i = 0; i < 40; i++) await event(`Jazz numéro ${i}`, day(new Date(Date.parse('2027-01-08') + i * 2 * 86400_000).toISOString().slice(0, 10)), await venue(`Salle ${i}`), new Date('2026-10-01T10:00:00Z'))
    await event('Trio du mardi', day('2027-01-19'), club, new Date('2027-01-04T10:00:00Z'))
    await event('Une vieille annonce', day('2027-01-20'), club, new Date('2026-10-01T10:00:00Z'))
    await store.setFlag('letter', true)
  }, 30_000)
  beforeEach(async () => {
    await m.db.delete(m.newsletterSubscribers).where(orm.like(m.newsletterSubscribers.email, '%@lettre.test'))
    await m.db.delete(m.users).where(orm.like(m.users.email, '%@lettre.test'))
  })
  afterAll(async () => {
    await store.setFlag('letter', false)
    await m.db.delete(m.newsletterSubscribers).where(orm.like(m.newsletterSubscribers.email, '%@lettre.test'))
    await m.db.delete(m.users).where(orm.like(m.users.email, '%@lettre.test'))
    if (made.events.length) await m.db.delete(m.events).where(orm.inArray(m.events.id, made.events))
    if (made.venues.length) await m.db.delete(m.venues).where(orm.inArray(m.venues.id, made.venues))
    if (made.logs.length) await m.db.delete(m.ingestionLogs).where(orm.inArray(m.ingestionLogs.id, made.logs))
  })

  it('jazz, un club et « une fois par mois » : le premier jeudi s’ouvre sur ses nouvelles dates, rien les autres jeudis', async () => {
    await subscriber('mois', { frequency: 'monthly', venueIds: [club] })
    const sent: number[] = []
    const bodies: EmailMessage[] = []
    for (let n = 0; n < 5; n++) {
      if (n === 3) await event('Quartet de février', day('2027-02-20'), club, new Date('2027-01-25T10:00:00Z'))
      const stats = await send(n)
      expect(stats.ok).toBe(true)
      if (!mails.length) continue
      sent.push(n)
      bodies.push(mails[0])
    }
    expect(sent).toEqual([0, 4]) // 7 janvier et 4 février
    const [jan, feb] = bodies
    expect(jan.subject.startsWith('Trio du mardi')).toBe(true)
    const first = jan.text.slice(jan.text.indexOf('TES LIEUX ET TES ARTISTES'), jan.text.indexOf('TON MOIS'))
    expect(first).toContain('Trio du mardi')
    expect(first).toContain('Tu suis Essai Club')
    // Annoncée en octobre : ce n'est plus une nouvelle.
    expect(first).not.toContain('vieille annonce')
    expect(jan.text).toContain('une fois par mois')
    expect(feb.text.slice(0, feb.text.indexOf('TON MOIS'))).toContain('Quartet de février')
    expect(feb.text).not.toContain('Trio du mardi')
    // Une deuxième exécution le même jeudi n'envoie rien.
    expect((await send(4)).sent).toBe(0)
  }, 30_000)

  it('toutes les deux semaines : un jeudi sur deux ; chaque semaine : tous', async () => {
    await subscriber('deux', { frequency: 'biweekly' })
    await subscriber('semaine', {})
    const got: string[][] = []
    for (let n = 0; n < 4; n++) {
      await send(n)
      got.push(mails.map((x) => x.to).sort())
    }
    expect(got).toEqual([[mail('deux'), mail('semaine')], [mail('semaine')], [mail('deux'), mail('semaine')], [mail('semaine')]])
  }, 30_000)

  it('un membre garde une seule liste : ce qu’il suit déjà ouvre sa lettre', async () => {
    const [user] = await m.db.insert(m.users).values({ email: mail('membre') }).returning()
    await m.db.insert(m.userFollows).values({ userId: user.id, kind: 'venue', venueId: club, label: 'Essai Club' })
    const air = await event('Air', day('2027-01-22'), await venue('Salle Air'), new Date('2027-01-05T10:00:00Z'), 'air')
    await event('Affaires sensibles', day('2027-01-21'), await venue('Salle Affaires'), new Date('2027-01-05T10:00:00Z'))
    const s = await subscriber('membre', { userId: user.id, frequency: 'monthly' })
    expect(await follows.addFollow(s, { kind: 'artist', name: 'Air' })).toMatchObject({ ok: true })
    expect((await follows.followsOf([s])).get(s.id)).toHaveLength(2)
    expect((await reload(s.id)).artists).toEqual([])
    const dates = await follows.loadNewDates((await follows.followsOf([s])).get(s.id)!, thursday(0))
    // « Air » en mots entiers : jamais « Affaires ».
    expect(dates.get('artist:air')?.map((d) => d.event.id)).toEqual([air])
    await send(0)
    expect(mails[0].text.slice(0, mails[0].text.indexOf('TON MOIS'))).toMatch(/Tu suis Essai Club[\s\S]*Tu suis Air|Tu suis Air[\s\S]*Tu suis Essai Club/)
    await follows.removeFollow(s, { kind: 'artist', id: 'air' })
    expect((await follows.followsOf([s])).get(s.id)?.map((f) => f.kind)).toEqual(['venue'])
  }, 30_000)

  it('sans compte : la liste vit sur l’abonné, puis rejoint le compte, jamais avant la confirmation', async () => {
    const twin = await venue('Essai Club (bis)', { canonicalVenueId: club })
    const s = await subscriber('visiteur', {})
    expect(await follows.addFollow(s, { kind: 'venue', id: twin })).toMatchObject({ ok: true, follow: { id: club, label: 'Essai Club' } })
    expect(await follows.addFollow(await reload(s.id), { kind: 'artist', name: 'Gaël Faye' })).toMatchObject({ ok: true })
    expect(await follows.addFollow(await reload(s.id), { kind: 'artist', name: 'GAEL FAYE' })).toMatchObject({ ok: true })
    expect(await follows.addFollow(s, { kind: 'venue', id: '00000000-0000-4000-8000-000000000000' })).toMatchObject({ ok: false })
    const full = await reload(s.id)
    expect([full.venueIds, full.artists]).toEqual([[club], ['Gaël Faye']])
    const [user] = await m.db.insert(m.users).values({ email: mail('visiteur') }).returning()
    await lists.adoptFollows({ ...full, confirmed: false }, user.id)
    expect(await m.db.select().from(m.userFollows).where(orm.eq(m.userFollows.userId, user.id))).toHaveLength(0)
    await store.saveMemberTastes(user.id, { ...EMPTY_TASTES, categories: ['expos'] })
    await store.syncLetterTastes(user.id, mail('visiteur'))
    const linked = await reload(s.id)
    expect([linked.userId, linked.venueIds, linked.artists, linked.categories]).toEqual([user.id, [], [], ['expos']])
    expect((await follows.followsOf([linked])).get(s.id)?.map((f) => f.id).sort()).toEqual([club, 'gael faye'].sort())
  })

  it('au plus trente lieux et trente artistes sans compte', async () => {
    const s = await subscriber('plein', { artists: Array.from({ length: 30 }, (_, i) => `Artiste ${i}`) })
    expect(await follows.addFollow(s, { kind: 'artist', name: 'Un de trop' })).toMatchObject({ ok: false })
    expect((await reload(s.id)).artists).toHaveLength(30)
  })

  it('le formulaire public enregistre le rythme et l’accord, sans jamais toucher une inscription déjà confirmée', async () => {
    const { NextRequest } = await import('next/server')
    const { POST } = await import('@/app/api/newsletter/route')
    const { GET } = await import('@/app/api/newsletter/confirm/route')
    const post = (body: object) => POST(new NextRequest('http://localhost/api/newsletter', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))
    mails.length = 0
    const body = { email: mail('neuf'), tastes: { ...EMPTY_TASTES, categories: ['concerts'], genres: ['jazz'] }, frequency: 'monthly', venueIds: [club, '00000000-0000-4000-8000-000000000000'], artists: ['Gaël Faye', 'gael  faye'] }
    expect((await post(body)).status).toBe(200)
    const s = (await store.findByEmail(mail('neuf')))!
    expect([s.confirmed, s.frequency, s.venueIds, s.artists]).toEqual([false, 'monthly', [club], ['Gaël Faye']])
    expect(s.consentText).toContain('une fois par mois')
    expect(s.consentText).toContain('mes lieux et mes artistes')
    expect(mails).toHaveLength(1)
    expect(mails[0].text).toContain('recevoir une fois par mois')
    const back = await GET(new NextRequest(`http://localhost/api/newsletter/confirm?token=${s.confirmToken}`))
    expect(back.headers.get('location')).toContain('/newsletter?confirmation=ok&rythme=monthly')
    // Déjà inscrit : un inconnu qui écrit la même adresse ne change rien.
    await post({ ...body, frequency: 'weekly', venueIds: [], artists: [] })
    expect(await reload(s.id)).toMatchObject({ confirmed: true, frequency: 'monthly', venueIds: [club] })
    expect((await post({ ...body, email: mail('faux'), frequency: 'daily' })).status).toBe(400)
  })

  it('le lien de la lettre règle le rythme et la liste ; la date annoncée suit, et se tait lettre éteinte', async () => {
    const { NextRequest } = await import('next/server')
    const { POST } = await import('@/app/api/newsletter/manage/route')
    const s = await subscriber('regle', {})
    const post = async (body: object, token = s.manageToken) => {
      const r = await POST(new NextRequest('http://localhost/api/newsletter/manage', { method: 'POST', body: JSON.stringify({ token, ...body }), headers: { 'content-type': 'application/json' } }))
      return { status: r.status, body: await r.json() }
    }
    const { isFirstThursday } = await import('./schedule')
    const monthly = await post({ action: 'frequency', frequency: 'monthly' })
    expect(isFirstThursday(monthly.body.nextLetter)).toBe(true)
    expect(await reload(s.id)).toMatchObject({ frequency: 'monthly', consentText: store.consentText('monthly') })
    expect((await post({ action: 'follow', follow: { kind: 'artist', name: 'Gaël Faye' } })).body.follow).toMatchObject({ id: 'gael faye' })
    expect((await post({ action: 'unfollow', follow: { kind: 'artist', id: 'gael faye' } })).status).toBe(200)
    expect((await reload(s.id)).artists).toEqual([])
    await store.setFlag('letter', false)
    expect((await post({ action: 'frequency', frequency: 'biweekly' })).body.nextLetter).toBeNull()
    await store.setFlag('letter', true)
    expect((await post({ action: 'stop' }, 'f'.repeat(64))).status).toBe(404)
  })
})
