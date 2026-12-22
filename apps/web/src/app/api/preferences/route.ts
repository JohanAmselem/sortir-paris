import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, userPreferences, users } from '@sortir/db'
import { syncLetterTastes } from '@/lib/letter/store'
import { GENRE_BY_SLUG } from '@/lib/tastes'
import { ARRONDISSEMENTS, CATEGORY_BY_SLUG, INTENT_BY_SLUG } from '@/lib/events/taxonomy'
import { ensureUserRow, errors, getSessionUser, limit, parseBody } from '@/lib/member/api'

export const dynamic = 'force-dynamic'

const slugList = (valid: (s: string) => boolean, max: number, label: string) =>
  z
    .array(z.string().max(40))
    .max(max)
    .default([])
    .refine((list) => list.every(valid), { message: `${label} inconnue dans la sélection.` })
    .transform((list) => [...new Set(list)])

const bodySchema = z.object({
  categories: slugList((s) => s in CATEGORY_BY_SLUG, 12, 'Catégorie'),
  ambiances: slugList((s) => s in INTENT_BY_SLUG, 8, 'Ambiance'),
  zones: slugList((s) => ARRONDISSEMENTS.includes(s), 20, 'Zone'),
  prefFree: z.boolean().default(false),
  /** Absent from the 1.x and 2.0 app: then left as they are. */
  genres: z.array(z.string().max(40)).max(20).transform((l) => [...new Set(l)].filter((g) => g in GENRE_BY_SLUG)).optional(),
  budget: z.enum(['any', '20', 'free']).optional(),
  /** Also mark onboarding as done (one request instead of two). */
  onboarded: z.boolean().optional(),
})

// GET /api/preferences
export async function GET() {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  try {
    const [prefs] = await db.select().from(userPreferences).where(eq(userPreferences.userId, user.id)).limit(1)
    return NextResponse.json(
      prefs
        ? { categories: prefs.categories, ambiances: prefs.ambiances, zones: prefs.zones, prefFree: prefs.prefFree, genres: prefs.genres, budget: prefs.budget }
        : null,
      { headers: { 'Cache-Control': 'private, no-store' } }
    )
  } catch (err) {
    console.error('[api/preferences] GET failed', err)
    return errors.server()
  }
}

// PUT /api/preferences — onboarding + settings. Stores slugs (text[]).
export async function PUT(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const limited = limit(request, 'preferences', 20, 60_000, user.id)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const { categories, ambiances, zones, prefFree, genres, budget, onboarded } = body.data

  try {
    await ensureUserRow(user)
    const values = {
      categories,
      ambiances,
      zones,
      prefFree: budget ? budget === 'free' : prefFree,
      budget: budget ?? (prefFree ? ('free' as const) : ('any' as const)),
      ...(genres ? { genres } : {}),
    }
    await db
      .insert(userPreferences)
      .values({ userId: user.id, ...values })
      .onConflictDoUpdate({ target: userPreferences.userId, set: { ...values, updatedAt: new Date() } })
    await syncLetterTastes(user.id, user.email).catch((err) => console.error('[api/preferences] letter sync failed', err))
    if (onboarded) {
      await db.update(users).set({ onboarded: true, updatedAt: new Date() }).where(eq(users.id, user.id))
    }
    return NextResponse.json({ success: true, preferences: values })
  } catch (err) {
    console.error('[api/preferences] PUT failed', err)
    return errors.server()
  }
}
