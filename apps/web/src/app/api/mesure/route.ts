import type { NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@sortir/db'
import { ROBOT_UA, appareil, empreinte, gesteMesure, pageMesuree, provenance, robotDeguise, sortieReservee } from '@/lib/mesure'
import { compterGeste, compterReservation, lireSignal, vide } from '@/lib/mesure-server'

export const dynamic = 'force-dynamic'

/** POST /api/mesure — une page vue du site (components/layout/page-counter.tsx), un clic sur « Réserver » ou un geste de la liste (lib/mesure.ts). */
export async function POST(request: NextRequest) {
  const ua = request.headers.get('user-agent') ?? ''
  const hote = request.headers.get('host') ?? ''
  const origine = request.headers.get('origin')
  if (!ua || ROBOT_UA.test(ua) || !hote || origine !== `https://${hote}`) return vide()
  const signal = await lireSignal(request)
  if (!signal) return vide()
  const { ip, corps } = signal
  const robot = corps.automate === true || robotDeguise(ua)
  const sortie = sortieReservee(corps.reservation)
  if (sortie) {
    try {
      if (!robot) await compterReservation(sortie)
    } catch (err) {
      console.error('[api/mesure] réservation', err instanceof Error ? err.message : 'erreur inconnue')
    }
    return vide()
  }
  if (corps.geste !== undefined) {
    const cle = gesteMesure(corps.geste, corps.detail)
    try {
      if (cle && !robot) await compterGeste(cle)
    } catch (err) {
      console.error('[api/mesure] geste', err instanceof Error ? err.message : 'erreur inconnue')
    }
    return vide()
  }
  const page = pageMesuree(corps.page)
  if (!page) return vide()
  const source = corps.interne === true ? 'interne' : provenance(corps.referent, corps.campagne, hote)
  try {
    if (robot) {
      // Ni visiteur ni page vue : une ligne à part, pour voir combien sont écartés.
      await db.execute(sql`
        select mesure_ajouter((now() at time zone 'Europe/Paris')::date, 'appareil', 'robot')
        from app_flags where key = 'mesure_visites' and enabled`)
      return vide()
    }
    await db.execute(sql`select mesure_page(${empreinte(ip, ua)}, ${page}, ${source}, ${appareil(ua)})`)
  } catch (err) {
    console.error('[api/mesure]', err instanceof Error ? err.message : 'erreur inconnue')
  }
  return vide()
}
