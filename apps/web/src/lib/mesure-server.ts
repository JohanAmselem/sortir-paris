import type { NextRequest } from 'next/server'
import { clientIp, rateLimit } from '@/lib/rate-limit'

/** Toujours la même réponse vide : la mesure ne gêne jamais la page, et un refus n'apprend rien à un robot. */
export const vide = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })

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
