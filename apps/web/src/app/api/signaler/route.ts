import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { deviceHash } from '@/lib/invites'
import { errors, idSchema, jsonError, limit, parseBody } from '@/lib/member/api'
import { REPORT_KINDS } from '@/lib/reports'
import { saveReport } from '@/lib/reports-server'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({ event: idSchema, kind: z.enum(REPORT_KINDS), device: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) })

/** POST /api/signaler {event, kind, device} — une erreur sur une fiche, sans compte ni texte. Va dans /admin/controle. */
export async function POST(request: NextRequest) {
  const limited = limit(request, 'report', 6, 60_000) ?? limit(request, 'report-day', 30, 86400_000)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  try {
    const result = await saveReport(body.data.event, body.data.kind, deviceHash(body.data.device))
    if (result === 'gone') return errors.notFound('Cette sortie n’est plus à l’affiche.')
    if (result === 'limit') return jsonError(429, 'Merci, c’est noté pour aujourd’hui. Reviens demain pour en signaler d’autres.')
    return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[api/signaler]', err instanceof Error ? err.message : 'erreur inconnue')
    return errors.server()
  }
}
