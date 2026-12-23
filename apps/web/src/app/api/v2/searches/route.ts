import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { ensureUserRow, errors, getSessionUser, jsonError, limit, parseBody, parseIdParam } from '@/lib/member/api'
import { addSearch, listSearches, removeSearch } from '@/lib/member/searches'
import { MAX_SEARCHES, searchToSave } from '@/lib/saved-search'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'private, no-store' }

/** GET /api/v2/searches — mes recherches suivies. */
export async function GET() {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  try {
    return NextResponse.json({ searches: await listSearches(user.id) }, { headers: noStore })
  } catch (err) {
    console.error('[api/v2/searches] GET failed', err)
    return errors.server()
  }
}

/** POST /api/v2/searches {params} — suivre une recherche de l'Agenda. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const limited = limit(request, 'v2-searches', 20, 60_000, user.id)
  if (limited) return limited
  const body = await parseBody(request, z.object({ params: z.string().min(1).max(1000) }))
  if (!body.ok) return body.response
  const wanted = searchToSave(body.data.params)
  if (!wanted) return errors.badRequest('Ajoute un mot ou un filtre : cette recherche est trop large pour une alerte.')
  try {
    await ensureUserRow(user)
    const search = await addSearch(user.id, wanted)
    if (!search) return jsonError(409, `Tu suis déjà ${MAX_SEARCHES} recherches. Retires-en une dans tes alertes.`)
    return NextResponse.json({ search }, { status: 201, headers: noStore })
  } catch (err) {
    console.error('[api/v2/searches] POST failed', err)
    return errors.server()
  }
}

/** DELETE /api/v2/searches?id= — ne plus suivre. */
export async function DELETE(request: NextRequest) {
  const user = await getSessionUser()
  if (!user) return errors.unauthorized()
  const id = parseIdParam(request.nextUrl.searchParams.get('id'))
  if (!id) return errors.badRequest('Identifiant invalide.')
  try {
    return (await removeSearch(user.id, id)) ? NextResponse.json({ ok: true }, { headers: noStore }) : errors.notFound()
  } catch (err) {
    console.error('[api/v2/searches] DELETE failed', err)
    return errors.server()
  }
}
