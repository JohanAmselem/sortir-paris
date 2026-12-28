import type { NextRequest } from 'next/server'
import { sql } from 'drizzle-orm'
import { db } from '@sortir/db'
import { empreinte, versionAppli } from '@/lib/mesure'
import { lireSignal, vide } from '@/lib/mesure-server'

export const dynamic = 'force-dynamic'

/** POST /api/mesure/appli — une ouverture de l'appli : le système et la version, rien d'autre. */
export async function POST(request: NextRequest) {
  const signal = await lireSignal(request)
  const version = versionAppli(signal?.corps.systeme, signal?.corps.version)
  if (!signal || !version) return vide()
  try {
    await db.execute(sql`select mesure_appli(${empreinte(signal.ip, request.headers.get('user-agent') ?? '', version)}, ${version})`)
  } catch (err) {
    console.error('[api/mesure/appli]', err instanceof Error ? err.message : 'erreur inconnue')
  }
  return vide()
}
