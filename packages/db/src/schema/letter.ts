import { boolean, date, index, pgTable, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { events } from './events'
import { newsletterSubscribers, users } from './users'

/** One row per letter and subscriber: reserved before sending, so never sent twice. */
export const newsletterDeliveries = pgTable(
  'newsletter_deliveries',
  {
    subscriberId: uuid('subscriber_id')
      .notNull()
      .references(() => newsletterSubscribers.id, { onDelete: 'cascade' }),
    issue: date('issue').notNull(),
    status: text('status').default('reserved').notNull(),
    eventIds: uuid('event_ids').array().default([]).notNull(),
    messageId: text('message_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.subscriberId, t.issue] }), index('idx_newsletter_deliveries_issue').on(t.issue, t.status)]
)

/** « On y va ? » : one link per member and outing. */
export const eventInvites = pgTable(
  'event_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    token: text('token').notNull().unique(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    /** Membre, ou appareil sans compte (sql/0019) : jamais les deux. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    deviceKey: text('device_key'),
    hostName: text('host_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.eventId), unique('event_invites_device_event_key').on(t.deviceKey, t.eventId), index('idx_event_invites_event').on(t.eventId)]
)

export const eventInviteReplies = pgTable(
  'event_invite_replies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    inviteId: uuid('invite_id')
      .notNull()
      .references(() => eventInvites.id, { onDelete: 'cascade' }),
    replyKey: text('reply_key').notNull(),
    name: text('name').notNull(),
    answer: text('answer').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.inviteId, t.replyKey)]
)

/** Secret address of a member's calendar (webcal). */
export const calendarFeeds = pgTable('calendar_feeds', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

/** Switches ('letter'): off until someone turns them on. */
export const appFlags = pgTable('app_flags', {
  key: text('key').primaryKey(),
  enabled: boolean('enabled').default(false).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})
