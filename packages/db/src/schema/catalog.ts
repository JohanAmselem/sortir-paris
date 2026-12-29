import { jsonb, pgTable, primaryKey, real, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { events } from './events'
import { venues } from './venues'

/** Field corrected by hand, kept by the database itself against every import step (sql/0020). */
export const catalogCorrections = pgTable('catalog_corrections', {
  id: uuid('id').primaryKey().defaultRandom(),
  eventId: uuid('event_id').references(() => events.id, { onDelete: 'cascade' }),
  venueId: uuid('venue_id').references(() => venues.id, { onDelete: 'cascade' }),
  field: text('field', { enum: ['title', 'date', 'venue', 'price', 'category', 'state', 'address'] }).notNull(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  /** What the source said that day; sourceNow: what it says since it changed its mind. */
  sourceValue: jsonb('source_value').$type<Record<string, unknown>>().notNull(),
  sourceNow: jsonb('source_now').$type<Record<string, unknown>>(),
  sourceChangedAt: timestamp('source_changed_at', { withTimezone: true }),
  reason: text('reason').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  liftedAt: timestamp('lifted_at', { withTimezone: true }),
})

/** « C'est juste » : the reason stays quiet as long as `seen` does not change. */
export const catalogChecks = pgTable(
  'catalog_checks',
  {
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    motif: text('motif').notNull(),
    seen: text('seen').notNull(),
    checkedAt: timestamp('checked_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.motif] })]
)

/** Close pairs of cards or venues, proposed by the import, decided by hand. a < b. */
export const catalogPairs = pgTable(
  'catalog_pairs',
  {
    kind: text('kind', { enum: ['event', 'venue'] }).notNull(),
    a: uuid('a').notNull(),
    b: uuid('b').notNull(),
    score: real('score').default(0).notNull(),
    proposedAt: timestamp('proposed_at', { withTimezone: true }).defaultNow().notNull(),
    decision: text('decision', { enum: ['same', 'two', 'later'] }),
    kept: uuid('kept'),
    /** Rows that pointed to the other one and follow it: put back when the merge is undone. */
    moved: uuid('moved').array().default([]).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    undoneAt: timestamp('undone_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.kind, t.a, t.b] })]
)

/** Original title → short title. A « proposed » one is never displayed. */
export const catalogTitles = pgTable('catalog_titles', {
  title: text('title').primaryKey(),
  short: text('short'),
  state: text('state', { enum: ['proposed', 'ok', 'refused'] }).default('proposed').notNull(),
  rule: text('rule', { enum: ['caps', 'cut', 'hand'] }).notNull(),
  proposedAt: timestamp('proposed_at', { withTimezone: true }).defaultNow().notNull(),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
})
