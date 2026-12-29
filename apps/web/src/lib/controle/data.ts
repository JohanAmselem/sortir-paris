/** Lecture de la page interne de contrôle (CAT-005, CAT-007, CAT-008, CAT-009). Aucune donnée de membre. */
import 'server-only'
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { catalogChecks, catalogCorrections, catalogPairs, catalogReports, catalogTitles, categories, db, events, venues, withStatementTimeout } from '@sortir/db'
import { getAgenda } from '@/lib/agenda'
import { liveCondition } from '@/lib/events/query'
import { TICKET_MAX_AGE_DAYS, freshTicket } from '@/lib/events/ticket'
import { safeUrl, sourceNamed } from '@/lib/format'
import { getHomeV2 } from '@/lib/home-v2'
import { formatLongDay, formatTime, isLongRun } from '@/lib/paris-time'
import { describe, type CorrectionField } from './correction'
import { formatPriceValue } from './format'
import { reportText } from '@/lib/reports'
import { openReport, openReports } from '@/lib/reports-server'
import { eveningControl } from '@/lib/verified-tonight-server'
import { DAILY_MAX, byExposure, exposureLabel, motifsOf, type Exposure, type Motif } from './motifs'

const READ_MS = 8_000
const PAIRS_SHOWN = 10
const TITLES_SHOWN = 20
/** Les plus vues parmi les fiches à motif : au-delà, une erreur ne touche presque personne. */
const CANDIDATES = 300

const day = (iso: string, timeKnown: boolean) => {
  const d = new Date(iso)
  return formatLongDay(d) + (timeKnown ? ` à ${formatTime(d)}` : '')
}

export interface DoubtfulCard {
  id: string
  slug: string
  title: string
  when: string
  venue: string | null
  venueAddress: string | null
  price: string
  source: string
  sourceUrl: string | null
  exposure: string
  motifs: Motif[]
  /** Valeurs actuelles, pour pré-remplir « Corriger ». */
  now: { date: string; time: string; end: string; price: string; from: boolean; category: string | null; venueZip: string | null }
}

const cols = {
  id: events.id,
  slug: events.slug,
  title: events.title,
  startDate: events.startDate,
  endDate: events.endDate,
  timeKnown: events.timeKnown,
  priceMin: events.priceMin,
  priceStatus: events.priceStatus,
  priceFrom: events.priceFrom,
  priceBefore: events.priceBefore,
  priceChangedAt: events.priceChangedAt,
  bookingUrl: events.bookingUrl,
  sourceUrl: events.sourceUrl,
  source: events.source,
  linkFailures: events.linkFailures,
  ticketShown: events.ticketShown,
  ticketShownAt: events.ticketShownAt,
  ticketShownSource: events.ticketShownSource,
  reasons: events.qualityReasons,
  viewCount: events.viewCount,
  category: categories.slug,
  venue: venues.name,
  venueAddress: venues.address,
  venueZip: venues.zipCode,
}

async function namesOf(values: Array<Record<string, unknown> | null>): Promise<Map<string, string>> {
  const ids = (k: string) => [...new Set(values.flatMap((v) => (v && typeof v[k] === 'string' ? [v[k] as string] : [])))]
  const [v, c] = [ids('venue_id'), ids('category_id')]
  const [vs, cs] = await Promise.all([
    v.length ? db.select({ id: venues.id, name: venues.name }).from(venues).where(inArray(venues.id, v)) : [],
    c.length ? db.select({ id: categories.id, name: categories.name }).from(categories).where(inArray(categories.id, c)) : [],
  ])
  return new Map([...vs, ...cs].map((r) => [r.id, r.name]))
}

const said = (field: CorrectionField, v: Record<string, unknown>, names: Map<string, string>) => describe(field, v, names, day, formatPriceValue)

/** Ce que tout le monde voit en ce moment : l'accueil et Ce soir. */
const frontPages = () => Promise.all([getHomeV2('tonight'), getAgenda({ when: 'tonight' }, { limit: 48 })])

/** Les fiches douteuses, au plus vingt, les plus vues d'abord. `waiting` : combien d'autres attendent. */
export async function doubtfulCards(now = new Date(), front = frontPages()): Promise<{ cards: DoubtfulCard[]; waiting: number }> {
  const [home, tonight] = await front
  const homeIds = [...home.picks, ...home.weekend, ...home.bigDates, ...home.expos].map((e) => e.id)
  const tonightIds = tonight.events.map((e) => e.id)
  const seen = [...new Set([...homeIds, ...tonightIds])]
  const soldOut = sql`(${events.ticketShown} = 'sold_out' and ${events.ticketShownSource} is distinct from 'hand' and ${events.ticketShownAt} > ${new Date(now.getTime() - TICKET_MAX_AGE_DAYS * 86400_000).toISOString()}::timestamptz)`
  const changed = sql`exists (select 1 from ${catalogCorrections} k where k.lifted_at is null and k.source_now is not null and (k.event_id = ${events.id} or k.venue_id = ${events.venueId}))`
  const reported = sql`exists (select 1 from ${catalogReports} where ${catalogReports.eventId} = ${events.id} and ${openReport})`
  const suspect = sql`(${events.linkFailures} > 0 or ${soldOut} or ${changed} or ${reported}
    or ${events.priceChangedAt} > ${new Date(now.getTime() - 3 * 86400_000).toISOString()}::timestamptz
    or (not ${events.timeKnown} and ${events.startDate} < ${new Date(now.getTime() + 31 * 86400_000).toISOString()}::timestamptz and (${events.endDate} is null or ${events.endDate} - ${events.startDate} <= interval '12 hours'))
    or ${events.qualityReasons} ? 'category_doubt')`
  const rows = await withStatementTimeout(READ_MS, (tx) =>
    tx
      .select(cols)
      .from(events)
      .leftJoin(venues, eq(events.venueId, venues.id))
      .leftJoin(categories, eq(events.categoryId, categories.id))
      .where(and(liveCondition(now), suspect))
      .orderBy(desc(seen.length ? sql`(${events.id} in ${seen})` : sql`false`), desc(events.viewCount), events.startDate)
      .limit(CANDIDATES)
  )
  if (!rows.length) return { cards: [], waiting: 0 }
  const ids = rows.map((r) => r.id)
  const [checks, reports, corrections] = await Promise.all([
    db.select().from(catalogChecks).where(inArray(catalogChecks.eventId, ids)),
    openReports(ids),
    db
      .select({ eventId: events.id, field: catalogCorrections.field, value: catalogCorrections.value, sourceNow: catalogCorrections.sourceNow })
      .from(catalogCorrections)
      .innerJoin(events, sql`(${events.id} = ${catalogCorrections.eventId} or ${events.venueId} = ${catalogCorrections.venueId})`)
      .where(and(isNull(catalogCorrections.liftedAt), isNotNull(catalogCorrections.sourceNow), inArray(events.id, ids))),
  ])
  const names = await namesOf(corrections.flatMap((c) => [c.value, c.sourceNow]))
  const quiet = new Set(checks.map((c) => `${c.eventId}|${c.motif}|${c.seen}`))

  const list = rows.flatMap((r) => {
    const start = r.startDate.toISOString()
    const end = r.endDate?.toISOString() ?? null
    const ticket = freshTicket({ state: r.ticketShown, seenAt: r.ticketShownAt?.toISOString() ?? null, source: r.ticketShownSource }, null, now)
    const told = reports.filter((x) => x.eventId === r.id)
    const motifs = motifsOf(
      {
        reports: told.length ? { text: reportText(told), last: new Date(Math.max(...told.map((x) => x.last.getTime()))).toISOString() } : null,
        startDate: start,
        timeKnown: r.timeKnown,
        longRun: isLongRun({ startDate: start, endDate: end, timeKnown: r.timeKnown }),
        priceMin: r.priceMin,
        priceBefore: r.priceBefore,
        priceChangedAt: r.priceChangedAt?.toISOString() ?? null,
        bookingUrl: r.bookingUrl ?? r.sourceUrl,
        linkFailures: r.linkFailures,
        soldOutBy: ticket === 'sold_out' && r.ticketShownSource && r.ticketShownSource !== 'hand' ? sourceNamed(r.ticketShownSource) : null,
        categoryDoubt: r.reasons.includes('category_doubt'),
        categorySlug: r.category,
        sourceChanges: corrections
          .filter((c) => c.eventId === r.id && c.sourceNow)
          .map((c) => ({ field: c.field, text: `Tu as gardé ${said(c.field, c.value, names)}, la source dit maintenant ${said(c.field, c.sourceNow!, names)}.`, seen: JSON.stringify(c.sourceNow) })),
      },
      now
    ).filter((m) => !quiet.has(`${r.id}|${m.key}|${m.seen}`))
    if (!motifs.length) return []
    const h = homeIds.indexOf(r.id)
    const t = tonightIds.indexOf(r.id)
    const exposure: Exposure = { place: h >= 0 ? 'home' : t >= 0 ? 'tonight' : 'views', rank: h >= 0 ? h : Math.max(t, 0), views: r.viewCount }
    return [{ r, start, end, motifs, exposure }]
  })
  const top = byExposure(list).slice(0, DAILY_MAX)
  const inputDay = (d: Date) => new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(d)
  const inputTime = (d: Date) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(d)
  return {
    waiting: list.length - top.length,
    cards: top.map(({ r, start, end, motifs, exposure }) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      when: day(start, r.timeKnown) + (end && isLongRun({ startDate: start, endDate: end, timeKnown: r.timeKnown }) ? `, jusqu’au ${day(end, false)}` : ''),
      venue: r.venue,
      venueAddress: r.venueAddress,
      price: r.priceStatus === 'unknown' ? 'Prix inconnu' : formatPriceValue(r.priceMin),
      source: sourceNamed(r.source),
      sourceUrl: safeUrl(r.bookingUrl ?? r.sourceUrl),
      exposure: exposureLabel(exposure),
      motifs,
      now: {
        date: inputDay(r.startDate),
        time: r.timeKnown ? inputTime(r.startDate) : '',
        end: r.endDate && isLongRun({ startDate: start, endDate: end, timeKnown: r.timeKnown }) ? inputDay(r.endDate) : '',
        price: r.priceStatus === 'unknown' ? '' : String(r.priceMin / 100).replace('.', ','),
        from: r.priceFrom,
        category: r.category,
        venueZip: r.venueZip,
      },
    })),
  }
}

export interface PairSide {
  id: string
  title: string
  line: string
  url: string
  source: string | null
}
export interface PairView {
  kind: 'event' | 'venue'
  a: PairSide
  b: PairSide
  /** La fiche gardée par défaut : la plus complète, puis la plus vue. */
  kept: string
}

async function sides(kind: 'event' | 'venue', ids: string[]): Promise<Map<string, PairSide & { weight: number }>> {
  if (!ids.length) return new Map()
  if (kind === 'event') {
    const rows = await db.select({ ...cols, image: events.imageUrl }).from(events).leftJoin(venues, eq(events.venueId, venues.id)).leftJoin(categories, eq(events.categoryId, categories.id)).where(inArray(events.id, ids))
    return new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          title: r.title,
          line: [day(r.startDate.toISOString(), r.timeKnown), r.venue, r.priceStatus === 'unknown' ? 'prix inconnu' : formatPriceValue(r.priceMin)].filter(Boolean).join(' · '),
          url: `/evenements/${r.slug}`,
          source: sourceNamed(r.source),
          weight: (r.image ? 1000 : 0) + (r.priceStatus !== 'unknown' ? 500 : 0) + (r.timeKnown ? 250 : 0) + Math.min(r.viewCount, 240),
        },
      ])
    )
  }
  const rows = await db
    .select({ id: venues.id, slug: venues.slug, name: venues.name, address: venues.address, zip: venues.zipCode, n: sql<number>`(select count(*)::int from ${events} e where e.venue_id = ${venues.id} and e.status = 'active')` })
    .from(venues)
    .where(inArray(venues.id, ids))
  return new Map(rows.map((r) => [r.id, { id: r.id, title: r.name, line: [[r.address, r.zip].filter(Boolean).join(', ') || 'adresse inconnue', `${r.n} sortie${r.n > 1 ? 's' : ''}`].join(' · '), url: `/lieux/${r.slug}`, source: null, weight: r.n }]))
}

async function pairViews(rows: Array<{ kind: 'event' | 'venue'; a: string; b: string; kept: string | null }>): Promise<PairView[]> {
  const of = (k: 'event' | 'venue') => rows.filter((r) => r.kind === k).flatMap((r) => [r.a, r.b])
  const [ev, ve] = await Promise.all([sides('event', of('event')), sides('venue', of('venue'))])
  return rows.flatMap((r) => {
    const map = r.kind === 'event' ? ev : ve
    const [a, b] = [map.get(r.a), map.get(r.b)]
    return a && b ? [{ kind: r.kind, a, b, kept: r.kept ?? (a.weight >= b.weight ? a.id : b.id) }] : []
  })
}

export async function pairsToReview() {
  const open = and(isNull(catalogPairs.decision), isNull(catalogPairs.undoneAt))
  const next = (kind: 'event' | 'venue') => db.select().from(catalogPairs).where(and(open, eq(catalogPairs.kind, kind))).orderBy(desc(catalogPairs.score), catalogPairs.a).limit(kind === 'event' ? PAIRS_SHOWN : PAIRS_SHOWN / 2)
  const [ev, ve, counts, merged] = await Promise.all([
    next('event'),
    next('venue'),
    db.select({ kind: catalogPairs.kind, n: sql<number>`count(*)::int` }).from(catalogPairs).where(open).groupBy(catalogPairs.kind),
    db.select().from(catalogPairs).where(eq(catalogPairs.decision, 'same')).orderBy(desc(catalogPairs.decidedAt)).limit(20),
  ])
  const [todo, done] = await Promise.all([pairViews([...ev, ...ve]), pairViews(merged)])
  return { todo, done, left: { event: counts.find((c) => c.kind === 'event')?.n ?? 0, venue: counts.find((c) => c.kind === 'venue')?.n ?? 0 } }
}

export async function titlesToReview() {
  const [rows, [count], done] = await Promise.all([
    // Les titres les plus vus d'abord.
    db
      .select({ title: catalogTitles.title, short: catalogTitles.short, views: sql<number>`coalesce((select sum(e.view_count) from ${events} e where e.title = ${catalogTitles.title}), 0)::int` })
      .from(catalogTitles)
      .where(eq(catalogTitles.state, 'proposed'))
      .orderBy(sql`${catalogTitles.short} is null`, desc(sql`coalesce((select sum(e.view_count) from ${events} e where e.title = ${catalogTitles.title}), 0)`), catalogTitles.title)
      .limit(TITLES_SHOWN),
    db.select({ n: sql<number>`count(*)::int`, blank: sql<number>`count(*) filter (where ${catalogTitles.short} is null)::int` }).from(catalogTitles).where(eq(catalogTitles.state, 'proposed')),
    db.select({ title: catalogTitles.title, short: catalogTitles.short }).from(catalogTitles).where(and(eq(catalogTitles.state, 'ok'), isNotNull(catalogTitles.reviewedAt))).orderBy(desc(catalogTitles.reviewedAt)).limit(20),
  ])
  return { rows, left: count?.n ?? 0, blank: count?.blank ?? 0, done }
}

export interface CorrectionView {
  id: string
  title: string
  url: string
  field: CorrectionField
  kept: string
  source: string
  sourceNow: string | null
  reason: string
  createdAt: Date
}

export async function activeCorrections(): Promise<CorrectionView[]> {
  const rows = await db
    .select({ c: catalogCorrections, title: events.title, slug: events.slug, venue: venues.name, venueSlug: venues.slug })
    .from(catalogCorrections)
    .leftJoin(events, eq(events.id, catalogCorrections.eventId))
    .leftJoin(venues, eq(venues.id, catalogCorrections.venueId))
    .where(isNull(catalogCorrections.liftedAt))
    .orderBy(desc(catalogCorrections.createdAt))
    .limit(100)
  const names = await namesOf(rows.flatMap((r) => [r.c.value, r.c.sourceValue, r.c.sourceNow]))
  return rows.map(({ c, title, slug, venue, venueSlug }) => ({
    id: c.id,
    title: title ?? venue ?? '',
    url: slug ? `/evenements/${slug}` : `/lieux/${venueSlug}`,
    field: c.field,
    kept: said(c.field, c.value, names),
    source: said(c.field, c.sourceValue, names),
    sourceNow: c.sourceNow ? said(c.field, c.sourceNow, names) : null,
    reason: c.reason,
    createdAt: c.createdAt,
  }))
}

/** Noms de lieux proposés dans « Corriger » : ceux qui ont des sorties à venir. */
export async function venueChoices(now = new Date()): Promise<Array<{ label: string }>> {
  const rows = await db
    .selectDistinct({ name: venues.name, address: venues.address })
    .from(venues)
    .innerJoin(events, eq(events.venueId, venues.id))
    .where(and(liveCondition(now), isNull(venues.canonicalVenueId)))
    .orderBy(venues.name)
  return rows.map((r) => ({ label: r.address ? `${r.name} · ${r.address}` : r.name }))
}

/** Toute la page en une lecture. */
export async function loadControl() {
  const front = frontPages()
  const [doubts, evening, pairs, titles, corrections, places, cats] = await Promise.all([
    doubtfulCards(new Date(), front),
    front.then(([home, tonight]) => eveningControl([...home.picks, ...tonight.events])),
    pairsToReview(),
    titlesToReview(),
    activeCorrections(),
    venueChoices(),
    db.select({ slug: categories.slug, name: categories.name }).from(categories).orderBy(asc(categories.name)),
  ])
  return { doubts, evening, pairs, titles, corrections, places, cats }
}
export type ControlData = Awaited<ReturnType<typeof loadControl>>
