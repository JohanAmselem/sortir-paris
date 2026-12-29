import { NextResponse, type NextRequest } from 'next/server'
import { BACK_TIMES, BUDGETS, rankEvening, type BackId, type BudgetId } from '@/lib/evening/evening'
import { stationBySlug } from '@/lib/evening/stations'
import { queryEvents } from '@/lib/events/query'
import { errors, limit } from '@/lib/member/api'
import { parisParts } from '@/lib/paris-time'
import type { EveningResponse } from '@/lib/api-v2/contract'

/** De quoi changer plusieurs fois de sortie sans nouvelle demande. */
const POOL = 15

/** GET /api/v2/evening?from=chatelet&budget=20&back=2330[&when=tomorrow] — trois choix pour ce soir. */
export async function GET(request: NextRequest) {
  const limited = limit(request, 'v2-evening', 60, 60_000)
  if (limited) return limited
  const sp = request.nextUrl.searchParams
  const station = stationBySlug(sp.get('from'))
  if (!station) return errors.badRequest('Choisis une station dans la liste.')
  const budget = (BUDGETS.find((b) => b.id === sp.get('budget'))?.id ?? 'tous') as BudgetId
  const back = (BACK_TIMES.find((b) => b.id === sp.get('back'))?.id ?? 'libre') as BackId
  const when = sp.get('when') === 'tomorrow' ? 'tomorrow' : 'tonight'
  try {
    // La même lecture pour toutes les stations : seul le budget change la requête.
    const page = await queryEvents({
      when,
      oneOffOnly: true,
      excludeOngoing: true,
      bookable: true,
      excludeCategories: ['cinema', 'expos'],
      sort: 'relevance',
      limit: 100,
      ...(budget === 'gratuit' ? { free: true } : budget === 'tous' ? {} : { maxPrice: Number(budget) }),
    })
    const evening = page.events.filter((e) => {
      const { hour } = parisParts(new Date(e.startDate))
      return hour >= 17 || hour < 4
    })
    const choices = rankEvening(evening, { station, back, now: new Date() }).slice(0, POOL)
    return NextResponse.json({ when, from: { slug: station.slug, name: station.name }, choices } satisfies EveningResponse, {
      headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300' },
    })
  } catch (err) {
    console.error('[api/v2/evening]', err)
    return errors.server()
  }
}
