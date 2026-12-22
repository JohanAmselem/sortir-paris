/** Abonnés de la lettre et goûts des membres (base de données). */
import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { alertSettings, appFlags, db, newsletterSubscribers, userPreferences, users } from '@sortir/db'
import { cleanTastes, hasTastes, type Tastes } from '@/lib/tastes'
import type { LetterResponse, LetterStatus } from '@/lib/api-v2/contract'

export type Subscriber = typeof newsletterSubscribers.$inferSelect

/** Texte accepté à l'inscription, gardé avec la date comme preuve de l'accord. */
export const CONSENT_TEXT = 'Je veux recevoir chaque jeudi « La lettre Paname » : des sorties à Paris choisies selon mes goûts. Je peux me désinscrire en un clic.'

export const newToken = () => randomBytes(24).toString('base64url')
export const isManageToken = (t: string) => /^[a-f0-9]{64}$/.test(t)

export function subscriberTastes(s: Subscriber): Tastes {
  return cleanTastes(s)
}

export function statusOf(s: Subscriber | null | undefined, now = new Date()): LetterStatus {
  if (!s) return 'none'
  if (s.unsubscribed) return 'off'
  if (!s.confirmed) return 'pending'
  return s.pausedUntil && s.pausedUntil > now ? 'paused' : 'active'
}

export async function findByEmail(email: string): Promise<Subscriber | null> {
  const [row] = await db.select().from(newsletterSubscribers).where(sql`lower(${newsletterSubscribers.email}) = ${email.toLowerCase()}`).limit(1)
  return row ?? null
}

export async function findByManageToken(token: string): Promise<Subscriber | null> {
  if (!isManageToken(token)) return null
  const [row] = await db.select().from(newsletterSubscribers).where(eq(newsletterSubscribers.manageToken, token)).limit(1)
  return row ?? null
}

// ── Goûts d'un membre ───────────────────────────────────────────────────────

/** Les goûts vivent dans user_preferences ; « en famille » et « gratuit » y gardent leur ancienne forme. */
export async function loadMemberTastes(userId: string): Promise<Tastes> {
  const [p] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).limit(1)
  if (!p) return cleanTastes(null)
  return cleanTastes({ ...p, family: p.ambiances.includes('en-famille'), budget: p.prefFree ? 'free' : p.budget })
}

export async function saveMemberTastes(userId: string, t: Tastes): Promise<void> {
  const base = { categories: t.categories, genres: t.genres, zones: t.zones, budget: t.budget, prefFree: t.budget === 'free' }
  await db
    .insert(userPreferences)
    .values({ userId, ...base, ambiances: t.family ? ['en-famille'] : [] })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: {
        ...base,
        // Les autres ambiances choisies avant restent.
        ambiances: t.family
          ? sql`case when 'en-famille' = any(${userPreferences.ambiances}) then ${userPreferences.ambiances} else array_append(${userPreferences.ambiances}, 'en-famille') end`
          : sql`array_remove(${userPreferences.ambiances}, 'en-famille')`,
        updatedAt: new Date(),
      },
    })
}

/** La lettre d'un membre suit ses goûts, où qu'il les change. */
export async function syncLetterTastes(userId: string, email: string | null | undefined): Promise<void> {
  if (!email) return
  const t = await loadMemberTastes(userId)
  await db.update(newsletterSubscribers).set({ ...t, userId }).where(sql`lower(${newsletterSubscribers.email}) = ${email.toLowerCase()}`)
}

export async function memberLetter(user: { id: string; email?: string | null }): Promise<LetterResponse> {
  const [tastes, sub] = await Promise.all([loadMemberTastes(user.id), user.email ? findByEmail(user.email) : null])
  const status = statusOf(sub)
  // Inscrit avec ses goûts avant d'avoir un compte : on les reprend.
  const own = hasTastes(tastes) || !sub ? tastes : subscriberTastes(sub)
  return { status, email: user.email ?? null, tastes: own, pausedUntil: status === 'paused' ? sub!.pausedUntil!.toISOString() : null }
}

/** Un membre connecté allume la lettre : son geste vaut accord, son adresse est déjà vérifiée. */
export async function subscribeMember(user: { id: string; email: string }, tastes: Tastes, source: string): Promise<void> {
  const now = new Date()
  const on = {
    ...tastes, userId: user.id, confirmed: true, confirmToken: null, unsubscribed: false, pausedUntil: null,
    stoppedReason: null, stoppedAt: null, consentAt: now, consentText: CONSENT_TEXT,
  }
  const existing = await findByEmail(user.email)
  if (existing) {
    await db.update(newsletterSubscribers).set({ ...on, confirmedAt: existing.confirmedAt ?? now }).where(eq(newsletterSubscribers.id, existing.id))
    return
  }
  await db
    .insert(newsletterSubscribers)
    .values({ email: user.email.toLowerCase(), source, ...on, confirmedAt: now })
    .onConflictDoUpdate({ target: newsletterSubscribers.email, set: { ...on, confirmedAt: now } })
}

// ── Arrêts ──────────────────────────────────────────────────────────────────

export type StopReason = 'member' | 'bounce' | 'complaint'

export async function stopById(id: string, reason: StopReason): Promise<void> {
  await db
    .update(newsletterSubscribers)
    .set({ unsubscribed: true, confirmToken: null, stoppedReason: reason, stoppedAt: new Date() })
    .where(eq(newsletterSubscribers.id, id))
}

/** Plainte ou adresse morte : plus aucun e-mail récurrent, lettre et alertes. */
export async function stopAddress(email: string, reason: 'bounce' | 'complaint'): Promise<{ letter: number; alerts: number }> {
  const address = email.trim().toLowerCase()
  const letter = await db
    .update(newsletterSubscribers)
    .set({ unsubscribed: true, confirmToken: null, stoppedReason: reason, stoppedAt: new Date() })
    .where(and(sql`lower(${newsletterSubscribers.email}) = ${address}`, eq(newsletterSubscribers.unsubscribed, false)))
    .returning({ id: newsletterSubscribers.id })
  const members = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${address}`).limit(5)
  for (const m of members) {
    await db
      .insert(alertSettings)
      .values({ userId: m.id, emailEnabled: false })
      .onConflictDoUpdate({ target: alertSettings.userId, set: { emailEnabled: false, updatedAt: new Date() } })
  }
  return { letter: letter.length, alerts: members.length }
}

// ── Interrupteur ────────────────────────────────────────────────────────────

export async function flagOn(key: string): Promise<boolean> {
  const [f] = await db.select({ enabled: appFlags.enabled }).from(appFlags).where(eq(appFlags.key, key)).limit(1)
  return f?.enabled === true
}

export async function setFlag(key: string, enabled: boolean): Promise<void> {
  await db
    .insert(appFlags)
    .values({ key, enabled })
    .onConflictDoUpdate({ target: appFlags.key, set: { enabled, updatedAt: new Date() } })
}
