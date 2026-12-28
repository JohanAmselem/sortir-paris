import type { NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@sortir/db'
import { ROBOT_UA, appareil, empreinte, pageMesuree, provenance } from '@/lib/mesure'
import { lireSignal, vide } from '@/lib/mesure-server'

export const dynamic = 'force-dynamic'

/** POST /api/mesure — une page vue du site (components/layout/page-counter.tsx). */
export async function POST(request: NextRequest) {
  const ua = request.headers.get('user-agent') ?? ''
  const hote = request.headers.get('host') ?? ''
  const origine = request.headers.get('origin')
  if (!ua || ROBOT_UA.test(ua) || !hote || origine !== `https://${hote}`) return vide()
  const signal = await lireSignal(request)
  const page = pageMesuree(signal?.corps.page)
  if (!signal || !page) return vide()
  const { ip, corps } = signal
  const source = corps.interne === true ? 'interne' : provenance(corps.referent, corps.campagne, hote)
  try {
    await db.execute(sql`select mesure_page(${empreinte(ip, ua)}, ${page}, ${source}, ${appareil(ua)})`)
  } catch (err) {
    console.error('[api/mesure]', err instanceof Error ? err.message : 'erreur inconnue')
  }
  return vide()
}
