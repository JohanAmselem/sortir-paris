/** Écritures de la page interne de contrôle. Chaque geste se défait. */
import 'server-only'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { catalogChecks, catalogCorrections, catalogPairs, catalogTitles, db, events, venues } from '@sortir/db'
import type { Correction, CorrectionField } from './correction'

type Row = Record<string, unknown>
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
const EVENT_COLS = new Set(['title', 'start_date', 'end_date', 'time_known', 'days_known', 'sessions', 'venue_id', 'category_id', 'status', 'ticket_shown', 'price_min', 'price_max', 'is_free', 'price_status', 'price_from', 'price_group'])
const VENUE_COLS = new Set(['address', 'zip_code', 'lat', 'lng'])

/** Écrit des colonnes d'une fiche ou d'un lieu depuis un objet, avec les types de la table. */
async function writeRow(tx: Tx, table: 'events' | 'venues', id: string, values: Row): Promise<void> {
  const allowed = table === 'events' ? EVENT_COLS : VENUE_COLS
  const keys = Object.keys(values).filter((k) => allowed.has(k))
  if (!keys.length) return
  const json = JSON.stringify(values)
  const sets = sql.join(keys.map((k) => sql`${sql.identifier(k)} = (jsonb_populate_record(t, ${json}::jsonb)).${sql.identifier(k)}`), sql`, `)
  await tx.execute(sql`update ${sql.identifier(table)} t set ${sets}${table === 'events' ? sql`, updated_at = now()` : sql``} where t.id = ${id}::uuid`)
}

export type Target = { event: string } | { venue: string }

/** Garde une correction : ce que dit la source aujourd'hui est noté, puis la fiche est corrigée. */
export async function saveCorrection(target: Target, field: CorrectionField, c: Correction, reason: string): Promise<boolean> {
  const venue = 'venue' in target
  const id = venue ? target.venue : target.event
  const table = venue ? 'venues' : 'events'
  return db.transaction(async (tx) => {
    const [row] = await tx.execute<{ line: Row }>(sql`select to_jsonb(t) as line from ${sql.identifier(table)} t where t.id = ${id}::uuid for update`)
    if (!row) return false
    const mine = venue ? eq(catalogCorrections.venueId, id) : eq(catalogCorrections.eventId, id)
    const [old] = await tx.select().from(catalogCorrections).where(and(mine, eq(catalogCorrections.field, field), isNull(catalogCorrections.liftedAt))).limit(1)
    // Corriger une correction : la source dit toujours ce qu'elle disait, pas ce qu'on avait écrit.
    const source = { ...Object.fromEntries(c.watched.map((k) => [k, row.line[k] ?? null])), ...pick(old?.sourceValue, c.watched), ...pick(old?.sourceNow, c.watched) }
    if (old) await tx.update(catalogCorrections).set({ liftedAt: new Date() }).where(eq(catalogCorrections.id, old.id))
    await tx.insert(catalogCorrections).values({ ...(venue ? { venueId: id } : { eventId: id }), field, value: c.value, sourceValue: source, reason })
    await writeRow(tx, table, id, c.value)
    return true
  })
}

const pick = (v: Row | null | undefined, keys: string[]): Row => (v ? Object.fromEntries(keys.filter((k) => k in v).map((k) => [k, v[k]])) : {})

/** Rend un champ à la source : la fiche reprend tout de suite ce qu'elle dit. */
export async function liftCorrection(id: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [c] = await tx.update(catalogCorrections).set({ liftedAt: new Date() }).where(and(eq(catalogCorrections.id, id), isNull(catalogCorrections.liftedAt))).returning()
    if (!c) return false
    const back = c.sourceNow ?? c.sourceValue
    await writeRow(tx, c.eventId ? 'events' : 'venues', (c.eventId ?? c.venueId)!, back)
    if (c.eventId && c.field === 'price') await tx.update(events).set({ priceBefore: null, priceChangedAt: null }).where(eq(events.id, c.eventId))
    return true
  })
}

export async function saveChecks(eventId: string, motifs: Array<{ key: string; seen: string }>): Promise<void> {
  if (!motifs.length) return
  await db
    .insert(catalogChecks)
    .values(motifs.map((m) => ({ eventId, motif: m.key, seen: m.seen })))
    .onConflictDoUpdate({ target: [catalogChecks.eventId, catalogChecks.motif], set: { seen: sql`excluded.seen`, checkedAt: new Date() } })
}

type Kind = 'event' | 'venue'
const pairIs = (kind: Kind, a: string, b: string) => and(eq(catalogPairs.kind, kind), eq(catalogPairs.a, a), eq(catalogPairs.b, b))

/** Deux séances, ou à laisser : la paire quitte la file, rien ne bouge dans le catalogue. */
export async function keepApart(kind: Kind, a: string, b: string, decision: 'two' | 'later'): Promise<boolean> {
  const rows = await db.update(catalogPairs).set({ decision, decidedAt: new Date() }).where(and(pairIs(kind, a, b), isNull(catalogPairs.decision))).returning({ a: catalogPairs.a })
  return rows.length > 0
}

/** Même sortie : l'autre fiche mène à celle qu'on garde. Aucun texte, prix ou date n'est recopié ici. */
export async function mergePair(kind: Kind, a: string, b: string, kept: string): Promise<boolean> {
  if (kept !== a && kept !== b) return false
  const other = kept === a ? b : a
  return db.transaction(async (tx) => {
    const [pair] = await tx.select().from(catalogPairs).where(and(pairIs(kind, a, b), isNull(catalogPairs.decision))).for('update').limit(1)
    if (!pair) return false
    let moved: string[]
    if (kind === 'event') {
      const live = await tx.select({ id: events.id }).from(events).where(and(inArray(events.id, [a, b]), isNull(events.canonicalEventId)))
      if (live.length < 2) return false
      moved = (await tx.update(events).set({ canonicalEventId: kept }).where(eq(events.canonicalEventId, other)).returning({ id: events.id })).map((r) => r.id)
      await tx.update(events).set({ canonicalEventId: kept, updatedAt: new Date() }).where(eq(events.id, other))
    } else {
      const live = await tx.select({ id: venues.id }).from(venues).where(and(inArray(venues.id, [a, b]), isNull(venues.canonicalVenueId)))
      if (live.length < 2) return false
      const alias = await tx.update(venues).set({ canonicalVenueId: kept }).where(eq(venues.canonicalVenueId, other)).returning({ id: venues.id })
      // Le programme suit tout de suite ; l'import ferait la même chose à son prochain passage.
      const shows = await tx.update(events).set({ venueId: kept }).where(eq(events.venueId, other)).returning({ id: events.id })
      moved = [...alias, ...shows].map((r) => r.id)
      await tx.update(venues).set({ canonicalVenueId: kept }).where(eq(venues.id, other))
    }
    await tx.update(catalogPairs).set({ decision: 'same', kept, moved, decidedAt: new Date(), undoneAt: null }).where(pairIs(kind, a, b))
    return true
  })
}

/** Séparer : chaque ligne déplacée revient à sa place, et la paire n'est plus proposée. */
export async function splitPair(kind: Kind, a: string, b: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [pair] = await tx.select().from(catalogPairs).where(and(pairIs(kind, a, b), eq(catalogPairs.decision, 'same'))).for('update').limit(1)
    if (!pair?.kept) return false
    const other = pair.kept === a ? b : a
    if (kind === 'event') {
      await tx.update(events).set({ canonicalEventId: null, updatedAt: new Date() }).where(and(eq(events.id, other), eq(events.canonicalEventId, pair.kept)))
      if (pair.moved.length) await tx.update(events).set({ canonicalEventId: other }).where(and(inArray(events.id, pair.moved), eq(events.canonicalEventId, pair.kept)))
    } else {
      await tx.update(venues).set({ canonicalVenueId: null }).where(and(eq(venues.id, other), eq(venues.canonicalVenueId, pair.kept)))
      if (pair.moved.length) {
        await tx.update(venues).set({ canonicalVenueId: other }).where(and(inArray(venues.id, pair.moved), eq(venues.canonicalVenueId, pair.kept)))
        await tx.update(events).set({ venueId: other }).where(and(inArray(events.id, pair.moved), eq(events.venueId, pair.kept)))
      }
    }
    await tx.update(catalogPairs).set({ decision: 'two', kept: null, moved: [], undoneAt: new Date() }).where(pairIs(kind, a, b))
    return true
  })
}

/** Publie un titre court (celui proposé, ou réécrit), ou garde l'original. */
export async function reviewTitle(title: string, short: string | null): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(catalogTitles).where(eq(catalogTitles.title, title)).for('update').limit(1)
    if (!row) return false
    await tx
      .update(catalogTitles)
      .set(short ? { short, state: 'ok', rule: short === row.short ? row.rule : 'hand', reviewedAt: new Date() } : { state: 'refused', reviewedAt: new Date() })
      .where(eq(catalogTitles.title, title))
    await tx.update(events).set({ shortTitle: short }).where(eq(events.title, title))
    return true
  })
}
