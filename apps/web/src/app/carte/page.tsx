import { MapWrapper } from '@/components/map/map-wrapper'
import { parseEventParams, buildEventParams } from '@/lib/events/params'
import { stationBySlug } from '@/lib/evening/stations'
import { hourLabel } from '@/lib/search/read-query'
import { understoodChips } from '@/lib/agenda-view'
import { resolveWindow } from '@/lib/paris-time'

export const metadata = {
  title: 'Carte des sorties à Paris : qu’y a-t-il autour de moi ?',
  description: 'La carte des sorties à Paris : concerts, expos, théâtre. Choisis ce soir, un jour ou un mois, et regarde ce qui se passe autour de toi.',
  alternates: { canonical: '/carte' },
}

type Props = { searchParams: Promise<Record<string, string | undefined>> }

const WHEN = new Set(['tonight', 'tomorrow', 'weekend', 'week', 'month'])

/** Une fenêtre, un mois (AAAA-MM) ou un jour (AAAA-MM-JJ) encore à venir. Sans choix : ce soir. */
function validWhen(v: string | null | undefined): string {
  if (!v || v === 'today' || v === 'now') return 'tonight'
  if (WHEN.has(v)) return v
  return /^\d{4}-\d{2}(-\d{2})?(\.\.\d{4}-\d{2}-\d{2})?$/.test(v) && resolveWindow(v) ? v : 'tonight'
}

/**
 * Les filtres de la liste que la carte n'a pas dans sa barre (quartier, prix, mot, heure…) :
 * appliqués, et dits dans une étiquette qu'on retire d'un geste.
 */
function carried(sp: Record<string, string | undefined>): { when: string | null; cat: string | null; free: boolean; extra: { params: string; label: string } | null } {
  const { lat: _lat, lng: _lng, zoom: _zoom, ...rest } = sp
  const query = parseEventParams(rest, new Date(), { readDates: true })
  const when = query.weekByDefault ? 'week' : (query.when ?? null)
  const cats = query.impliedCategories ? [] : (query.categories ?? [])
  const cat = cats.length === 1 ? cats[0] : null
  const station = stationBySlug(query.station)
  const params = buildEventParams({ ...query, when: null, weekByDefault: false, free: false, excludeCategories: [], categories: cat ? [] : cats, sort: undefined })
  const label = understoodChips(
    {
      when: null,
      whenLabel: null,
      text: query.q ?? null,
      categories: cat ? [] : cats,
      free: false,
      genres: query.genres,
      topics: query.topics,
      intents: query.intents,
      ...(query.hour ? { hour: { param: '', label: hourLabel(query.hour) } } : {}),
      ...(station ? { station: { slug: station.slug, name: station.name, label: `près de ${station.name}` } } : {}),
    },
    params,
    sp.q
  )
    .map((c) => c.label)
    .join(' · ')
  return { when, cat, free: Boolean(query.free), extra: label ? { params: params.toString(), label } : null }
}

export default async function CartePage({ searchParams }: Props) {
  const sp = await searchParams
  const lat = Number(sp.lat)
  const lng = Number(sp.lng)
  const zoom = Number(sp.zoom)
  const initialView =
    Number.isFinite(lat) && Number.isFinite(lng) && lat > 48.1 && lat < 49.3 && lng > 1.4 && lng < 3.6
      ? { lat, lng, zoom: Number.isFinite(zoom) && zoom >= 9 && zoom <= 18 ? zoom : 15 }
      : null
  const from = carried(sp)
  const station = stationBySlug(sp.pres) ?? null

  return (
    <div className="relative" data-plein-ecran>
      <h1 className="sr-only">Carte des sorties à Paris</h1>
      <div className="h-[calc(100dvh-3.5rem-4rem-env(safe-area-inset-bottom))] md:h-[calc(100dvh-4rem)]">
        <MapWrapper
          initialView={initialView ?? (station ? { lat: station.lat, lng: station.lng, zoom: 14 } : null)}
          initialState={{
            when: validWhen(from.when),
            cat: from.cat,
            free: from.free,
            noCinema: sp.xcat === 'cinema',
            extra: from.extra,
          }}
        />
      </div>
    </div>
  )
}
