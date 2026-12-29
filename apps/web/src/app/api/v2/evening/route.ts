import { NextResponse, type NextRequest } from 'next/server'
import { BACK_TIMES, BUDGETS, LEAVE_TIMES, rankEvening, unlocks, type EveningCriteria } from '@/lib/evening/evening'
import { stationBySlug } from '@/lib/evening/stations'
import { queryEvents } from '@/lib/events/query'
import { errors, limit } from '@/lib/member/api'
import { parisParts } from '@/lib/paris-time'
import type { CardEvent } from '@/lib/events/types'
import type { EveningResponse } from '@/lib/api-v2/contract'

/** De quoi changer plusieurs fois de sortie sans nouvelle demande. */
const POOL = 15
const PAGE = 100
const MAX_PAGES = 4

/**
 * Tout ce qui peut faire une soirée, classé par intérêt. La même lecture (gardée en mémoire) pour toutes
 * les stations, tous les budgets et toutes les heures : les nombres annoncés sont donc ceux qu'on verra.
 */
async function eveningEvents(when: 'tonight' | 'tomorrow'): Promise<CardEvent[]> {
  const read = (offset: number) =>
    queryEvents({ when, sureSession: true, excludeOngoing: true, bookable: true, excludeCategories: ['cinema', 'expos'], sort: 'relevance', limit: PAGE, offset })
  const first = await read(0)
  const pages = Math.min(MAX_PAGES, Math.ceil(first.total / PAGE))
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => read((i + 1) * PAGE)))
  const seen = new Set<string>()
  return [first, ...rest]
    .flatMap((p) => p.events)
    .filter((e) => {
      const { hour } = parisParts(new Date(e.startDate))
      if (seen.has(e.id) || (hour < 17 && hour >= 4)) return false
      seen.add(e.id)
      return true
    })
}

/** GET /api/v2/evening?from=chatelet&budget=25&back=2100&leave=1900[&when=tomorrow] — trois choix pour ce soir. */
export async function GET(request: NextRequest) {
  const limited = limit(request, 'v2-evening', 60, 60_000)
  if (limited) return limited
  const sp = request.nextUrl.searchParams
  const station = stationBySlug(sp.get('from'))
  if (!station) return errors.badRequest('Choisis une station dans la liste.')
  const asked: EveningCriteria = {
    station,
    budget: BUDGETS.find((b) => b.id === sp.get('budget'))?.id ?? 'tous',
    back: BACK_TIMES.find((b) => b.id === sp.get('back'))?.id ?? 'libre',
    leave: LEAVE_TIMES.find((t) => t === sp.get('leave')) ?? 'maintenant',
  }
  const when = sp.get('when') === 'tomorrow' ? 'tomorrow' : 'tonight'
  try {
    const list = await eveningEvents(when)
    const now = new Date()
    const choices = rankEvening(list, { ...asked, now }).slice(0, POOL)
    const unlock = unlocks(list, asked, when, now)
    return NextResponse.json({ when, from: { slug: station.slug, name: station.name }, choices, unlock } satisfies EveningResponse, {
      headers: { 'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300' },
    })
  } catch (err) {
    console.error('[api/v2/evening]', err)
    return errors.server()
  }
}
