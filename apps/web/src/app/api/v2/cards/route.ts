import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { LOCAL_SAVES_MAX } from '@/lib/local-saves'
import { errors, idSchema, limit, parseBody } from '@/lib/member/api'
import { getCardsByIds } from '@/lib/member/member'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({ ids: z.array(idSchema).min(1).max(LOCAL_SAVES_MAX) })

/**
 * POST /api/v2/cards {ids} — les cartes à jour de sorties gardées sans compte (MES-001).
 * En POST : la liste de quelqu'un n'a pas à rester dans une adresse. Rien n'est enregistré.
 */
export async function POST(request: NextRequest) {
  const limited = limit(request, 'v2-cards', 30, 60_000)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  try {
    return NextResponse.json({ events: await getCardsByIds([...new Set(body.data.ids)]) }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    console.error('[api/v2/cards] failed', err)
    return errors.server()
  }
}
