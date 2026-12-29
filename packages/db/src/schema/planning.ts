import { index, jsonb, pgTable, primaryKey, smallint, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { events } from './events'
import { users } from './users'

/** Managed in packages/db/sql/0015_plusieurs_choix_et_recherches.sql. */

/** « On y va ? » with 2 or 3 outings in one link. */
export const eventPolls = pgTable(
  'event_polls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    token: text('token').notNull().unique(),
    /** Membre, ou appareil sans compte (sql/0019) : jamais les deux. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    deviceKey: text('device_key'),
    hostName: text('host_name').notNull(),
    /** Sorted event ids: asking again for the same outings returns the same link. */
    eventsKey: text('events_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.eventsKey), unique('event_polls_device_events_key').on(t.deviceKey, t.eventsKey)]
)

export const eventPollOptions = pgTable(
  'event_poll_options',
  {
    pollId: uuid('poll_id')
      .notNull()
      .references(() => eventPolls.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    position: smallint('position').notNull(),
    /** La séance proposée, quand la sortie se joue plusieurs jours (sql/0019). */
    sessionAt: timestamp('session_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.pollId, t.eventId] }), index('idx_event_poll_options_event').on(t.eventId)]
)

export const eventPollReplies = pgTable(
  'event_poll_replies',
  {
    pollId: uuid('poll_id')
      .notNull()
      .references(() => eventPolls.id, { onDelete: 'cascade' }),
    replyKey: text('reply_key').notNull(),
    name: text('name').notNull(),
    answers: jsonb('answers').$type<Record<string, 'yes' | 'maybe' | 'no'>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.pollId, t.replyKey] })]
)

/** A followed search (« jazz à moins de 20 € »). */
export const savedSearches = pgTable(
  'saved_searches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    params: text('params').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
  },
  (t) => [unique().on(t.userId, t.params)]
)

/** « Tu y es allé ? » */
export const outingFeedback = pgTable(
  'outing_feedback',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    answer: text('answer', { enum: ['loved', 'went', 'missed'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.eventId] }), index('idx_outing_feedback_event').on(t.eventId)]
)
