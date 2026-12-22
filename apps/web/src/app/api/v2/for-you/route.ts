import { NextResponse, type NextRequest } from 'next/server'
import { getForYou } from '@/lib/for-you'
import { memberLetter } from '@/lib/letter/store'
import { errors, getSessionUser, limit } from '@/lib/member/api'
import { hasTastes, tastesFromParams } from '@/lib/tastes'

export const dynamic = 'force-dynamic'

/** GET /api/v2/for-you — « Pour toi », selon les goûts de l'adresse, sinon ceux du compte. */
export async function GET(request: NextRequest) {
  const limited = limit(request, 'v2-for-you', 60, 60_000)
  if (limited) return limited
  try {
    let tastes = tastesFromParams(request.nextUrl.searchParams)
    if (!hasTastes(tastes)) {
      const user = await getSessionUser()
      if (user) tastes = (await memberLetter(user)).tastes
    }
    return NextResponse.json(await getForYou(tastes), { headers: { 'Cache-Control': 'private, max-age=300' } })
  } catch (err) {
    console.error('[api/v2/for-you]', err)
    return errors.server()
  }
}
