import 'server-only'
import type { NextResponse } from 'next/server'
import { z } from 'zod'
import { DEVICE_LINKS_PER_DAY, deviceHash, deviceLinksToday, type LinkHost } from '@/lib/invites'
import { ensureUserRow, errors, getSessionUser, jsonError, limit } from './api'

/** Le numéro tiré au hasard dans le navigateur (lib/device-key.ts). */
export const deviceSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).optional()

/**
 * Qui crée un lien « On y va ? » : le membre connecté, sinon l'appareil (PAR-003), avec des
 * limites plus basses. Sans l'un ni l'autre (ancienne appli) : la connexion, comme avant.
 */
export async function linkHost(request: Request, device: string | undefined): Promise<{ host: LinkHost } | { response: NextResponse }> {
  const user = await getSessionUser()
  if (user) {
    const limited = limit(request, 'v2-links', 20, 60_000, user.id)
    if (limited) return { response: limited }
    await ensureUserRow(user)
    return { host: { userId: user.id } }
  }
  if (!device) return { response: errors.unauthorized() }
  const limited = limit(request, 'v2-links-visitor', 5, 60_000) ?? limit(request, 'v2-links-visitor-day', 40, 86400_000)
  if (limited) return { response: limited }
  const key = deviceHash(device)
  if ((await deviceLinksToday(key)) >= DEVICE_LINKS_PER_DAY) return { response: jsonError(429, 'Dix liens par jour sans compte. Réessaie demain, ou connecte-toi.') }
  return { host: { device: key } }
}
