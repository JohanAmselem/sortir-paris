import type { NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@sortir/db'
import { BILLET, COMPTE, billetterie } from '@/lib/mesure'
import { clientIp, rateLimit } from '@/lib/rate-limit'

/** Toujours la même réponse vide : la mesure ne gêne jamais la page, et un refus n'apprend rien à un robot. */
export const vide = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })

/** Un compte de plus venu de cette page : un nombre par jour, sans lien avec le compte. Ne gêne jamais l'inscription. */
export async function compterInscription(depuis: string): Promise<void> {
  if (process.env.VERCEL_ENV !== 'production') return
  try {
    await db.execute(sql`
      select mesure_ajouter((now() at time zone 'Europe/Paris')::date, 'provenance', ${(COMPTE + depuis).slice(0, 160)})
      from app_flags where key = 'mesure_visites' and enabled`)
  } catch (err) {
    console.error('[mesure] inscription', err instanceof Error ? err.message : 'erreur inconnue')
  }
}

/** Un clic de plus vers la billetterie de cette sortie ; une sortie inconnue ne compte pas. */
export async function compterReservation(sortie: string): Promise<void> {
  const [lien] = (await db.execute(sql`
    select coalesce(nullif(booking_url, ''), source_url) as adresse from events where id = ${sortie}::uuid`)) as unknown as Array<{ adresse: string | null }>
  const nom = billetterie(lien?.adresse)
  if (!nom) return
  await db.execute(sql`
    select mesure_ajouter((now() at time zone 'Europe/Paris')::date, 'provenance', ${BILLET + nom})
    from app_flags where key = 'mesure_visites' and enabled`)
}

/** Un geste de plus ce jour (MSR-001) ; `cle` sort de `gesteMesure`, jamais du navigateur. */
export async function compterGeste(cle: string): Promise<void> {
  await db.execute(sql`
    select mesure_ajouter((now() at time zone 'Europe/Paris')::date, 'provenance', ${cle})
    from app_flags where key = 'mesure_visites' and enabled`)
}

/** Le corps d'un signal de mesure, ou `null` : hors production, trop fréquent, trop long ou illisible. */
export async function lireSignal(request: NextRequest): Promise<{ ip: string; corps: Record<string, unknown> } | null> {
  // Les aperçus et les postes de travail partagent la base de production : eux ne comptent pas.
  if (process.env.VERCEL_ENV !== 'production') return null
  const ip = clientIp(request.headers)
  if (!rateLimit(`mesure:${ip}`, 120, 60_000).ok) return null
  if (Number(request.headers.get('content-length') ?? 0) > 4000) return null
  try {
    const corps: unknown = JSON.parse((await request.text()).slice(0, 4000))
    return corps && typeof corps === 'object' && !Array.isArray(corps) ? { ip, corps: corps as Record<string, unknown> } : null
  } catch {
    return null
  }
}
