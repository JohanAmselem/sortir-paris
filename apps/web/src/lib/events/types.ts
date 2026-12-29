import type { PriceCondition } from '../format'
import type { HourFilter, IgnoredText } from '../search/read-query'

/**
 * Lean, serialisable event shape used by every card and list.
 * Dates are ISO strings so results can go through the Next data cache.
 */
export interface CardEvent {
  id: string
  slug: string
  title: string
  shortDesc: string | null
  imageUrl: string | null
  startDate: string
  endDate: string | null
  timeKnown: boolean
  priceMin: number
  priceMax: number
  priceStatus: 'free' | 'paid' | 'unknown'
  isFree: boolean
  /** « dès 15 € » : la source annonce plusieurs tarifs (sql/0018). */
  priceFrom?: boolean
  /** Prix pour le groupe entier, pas par personne. */
  priceGroup?: boolean
  priceCondition?: PriceCondition
  /** La date affichée est une vraie séance donnée par la source, pas le début d'une période (sql/0018). */
  session?: { minutes: number | null }
  saveCount: number
  qualityScore: number
  category: { slug: string; name: string; icon: string | null } | null
  venue: {
    name: string
    slug: string
    arrondissement: string | null
    /** Town, shown for venues outside Paris (Montreuil, Saint-Denis…). */
    city?: string | null
    lat: number | null
    lng: number | null
    /** One of the "lieux phares" (lib/venues-signature.ts). */
    signature?: boolean
  } | null
  /**
   * Set when the card stands for several séances of the same film (cinema
   * listings show one card per film, linking to /films/[slug]).
   */
  film?: { slug: string; seances: number; salles: number; nextTimes: string[] } | null
  /** Distance in km when the query was geolocated. */
  distanceKm?: number | null
  /** Why this event is shown (recommendations, picks). */
  reason?: string | null
  /** Added to the catalogue within the last 7 days ("Nouvelle date"). */
  isNew?: boolean
  /** Sold out according to the ticket office, read within the last days (lib/events/ticket.ts). */
  soldOut?: boolean
}

export type SortKey = 'relevance' | 'soon' | 'popular' | 'distance' | 'ending' | 'random'

export interface EventQuery {
  /** Window key ('tonight', 'weekend'…) or YYYY-MM-DD. Default: everything live. */
  when?: string | null
  categories?: string[]
  /** Arrondissements: '1er', '2e' … '20e' */
  arrondissements?: string[]
  free?: boolean
  /** Max price in euros (free events included). */
  maxPrice?: number | null
  intents?: string[]
  /** Narrow topics from the search box (see TOPIC_RULES), e.g. 'humour'. */
  topics?: string[]
  /** Categories guessed from a music style: not shown as filters. */
  impliedCategories?: boolean
  /** Music styles (lib/tastes.ts), OR-ed. Only narrow musical outings: an exhibition always passes. */
  genres?: string[]
  /** Only events a source confirmed within N days (the letter). */
  seenWithinDays?: number | null
  /** Only events added to the catalogue after this date, ISO (followed searches). */
  createdAfter?: string | null
  /** Categories left out (e.g. cinema on "Ce soir", shown in its own block). */
  excludeCategories?: string[]
  /** Leave out events with this exact title (case-insensitive): "Tu aimeras aussi". */
  excludeTitle?: string | null
  /** One card per film for cinema séances (default true). */
  groupFilms?: boolean
  near?: { lat: number; lng: number; radiusKm?: number } | null
  /** Station nommée dans la recherche (slug) : `near` vient d'elle, la liste reste triée par date. */
  station?: string | null
  /** « après 22 h » : heure de début, à Paris. Écarte les sorties sans heure connue. */
  hour?: HourFilter | null
  /** Aucun jour demandé avec une heure : on lit les 7 prochains jours, et on le dit. */
  weekByDefault?: boolean
  /** Ce qu'on n'a pas su prendre en compte dans le texte. */
  ignored?: IgnoredText[]
  /** 'paris' = Paris intra-muros only, 'banlieue' = outside Paris only. Default: both. */
  zone?: 'paris' | 'banlieue' | null
  q?: string | null
  venueSlug?: string | null
  excludeIds?: string[]
  /** Restrict to these ids (still live only). */
  ids?: string[]
  /** Only long runs (exhibitions, seasons) ending within N days. */
  runsEndingWithinDays?: number | null
  /** Only one-off events (no exhibitions / long runs). */
  oneOffOnly?: boolean
  /** Only what has not started yet (« Notre choix »). */
  notStarted?: boolean
  /** What we may recommend: not sold out, booking link not dead. Lists keep showing everything. */
  bookable?: boolean
  /** Une sortie qui se rejoue seulement si sa séance est confirmée par la source (Trois choix). */
  sureSession?: boolean
  /** Only long runs (exhibitions, seasons) — the agenda shows them apart. */
  runsOnly?: boolean
  /** Only what starts in the window (or from now): the agenda's day list, runs included. */
  excludeOngoing?: boolean
  /** Only what already started before the window and still runs (« À l'affiche »). */
  ongoingOnly?: boolean
  /** Only events at a "lieu phare" (lib/venues-signature.ts). */
  signatureOnly?: boolean
  /** Only events with an image (homepage blocks). */
  withImage?: boolean
  sort?: SortKey
  limit?: number
  offset?: number
  /** Keyset cursor (sort 'soon' only): no page limit, unlike offset. */
  cursor?: string | null
}

export interface EventPage {
  events: CardEvent[]
  total: number
  hasMore: boolean
  /** Next page for sort 'soon' (pass back as `cursor`), null at the end. */
  nextCursor?: string | null
}
