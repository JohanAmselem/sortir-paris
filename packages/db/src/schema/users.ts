import { sql } from 'drizzle-orm'
import { pgTable, uuid, text, boolean, integer, smallint, timestamp } from 'drizzle-orm/pg-core'

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').unique().notNull(),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  onboarded: boolean('onboarded').default(false).notNull(),
  // Gamification
  xp: integer('xp').default(0).notNull(),
  level: smallint('level').default(1).notNull(),
  badges: text('badges').default('').notNull(), // comma-separated badge slugs
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const userPreferences = pgTable('user_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  categories: text('categories').array().default([]).notNull(), // category slugs
  zones: text('zones').array().default([]).notNull(),
  ambiances: text('ambiances').array().default([]).notNull(), // ambiance slugs
  prefFree: boolean('pref_free').default(false).notNull(),
  /** Music styles (lib/tastes.ts) and budget: 'any' | '20' | 'free'. */
  genres: text('genres').array().default([]).notNull(),
  budget: text('budget').default('any').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const newsletterSubscribers = pgTable('newsletter_subscribers', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').unique().notNull(),
  confirmed: boolean('confirmed').default(false).notNull(),
  confirmToken: text('confirm_token'),
  unsubscribed: boolean('unsubscribed').default(false).notNull(),
  source: text('source'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  categories: text('categories').array().default([]).notNull(),
  genres: text('genres').array().default([]).notNull(),
  family: boolean('family').default(false).notNull(),
  zones: text('zones').array().default([]).notNull(),
  budget: text('budget').default('any').notNull(),
  /** 'weekly' | 'biweekly' | 'monthly' (sql/0022). */
  frequency: text('frequency').default('weekly').notNull(),
  /** Lieux et artistes choisis sans compte ; un membre garde sa liste dans user_follows. */
  venueIds: uuid('venue_ids').array().default([]).notNull(),
  artists: text('artists').array().default([]).notNull(),
  consentAt: timestamp('consent_at', { withTimezone: true }),
  consentText: text('consent_text'),
  pausedUntil: timestamp('paused_until', { withTimezone: true }),
  /** 'member' | 'bounce' | 'complaint' */
  stoppedReason: text('stopped_reason'),
  stoppedAt: timestamp('stopped_at', { withTimezone: true }),
  /** Secret link in every letter: tastes, pause, unsubscribe without a password. */
  manageToken: text('manage_token')
    .default(sql`(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))`)
    .notNull(),
})
