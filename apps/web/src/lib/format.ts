/** Price & misc formatting. Prices are stored in centimes. */

export interface PriceInfo {
  priceMin: number
  priceMax: number
  priceStatus?: 'free' | 'paid' | 'unknown' | null
  isFree?: boolean | null
  /** Plusieurs tarifs annoncés par la source, un seul connu : « dès 15 € » (sql/0018). */
  priceFrom?: boolean | null
  /** Prix pour le groupe entier. */
  priceGroup?: boolean | null
  priceCondition?: PriceCondition | null
}

export type PriceCondition = 'consommation' | 'adhesion' | 'chapeau'
const CONDITIONS: Record<PriceCondition, string> = { consommation: 'Consommation obligatoire', adhesion: 'Adhésion obligatoire', chapeau: 'Participation libre, au chapeau' }
/** Ce qu'il faudra payer en plus d'un prix, ou d'une « entrée gratuite ». */
export const conditionLabel = (c: PriceCondition | null | undefined): string | null => (c ? CONDITIONS[c] : null)

/** Rounded to the euro: "19,99 €" reads as noise on a card. */
function euros(cents: number): string {
  return `${Math.max(1, Math.round(cents / 100))} €`
}

/** Below this, a "paid" price is almost always a booking fee or a parsing error. */
const SUSPICIOUS_PRICE_CENTS = 300

export type PriceTone = 'free' | 'paid' | 'unknown'

/** "Gratuit", "12 €", "Dès 12 €", "12 – 35 €", "Prix sur le site", "Prix non communiqué". */
export function formatPrice(p: PriceInfo): { label: string; tone: PriceTone } {
  const status = p.priceStatus ?? (p.isFree ? 'free' : p.priceMax > 0 || p.priceMin > 0 ? 'paid' : 'unknown')
  if (status === 'free') return { label: 'Gratuit', tone: 'free' }
  const min = Math.min(p.priceMin, p.priceMax || p.priceMin)
  const max = Math.max(p.priceMin, p.priceMax)
  if (status === 'unknown' || max <= 0) return { label: 'Prix non communiqué', tone: 'unknown' }
  if ((min > 0 && min < SUSPICIOUS_PRICE_CENTS) || max < SUSPICIOUS_PRICE_CENTS) return { label: 'Prix sur le site', tone: 'unknown' }
  if (p.priceGroup) return { label: `${min < max || p.priceFrom ? 'Dès ' : ''}${euros(min || max)} pour le groupe`, tone: 'paid' }
  if (min <= 0 || min === max) return { label: p.priceFrom ? `Dès ${euros(max)}` : euros(max), tone: 'paid' }
  if (max > min * 3) return { label: `Dès ${euros(min)}`, tone: 'paid' }
  return { label: `${euros(min).replace(' €', '')} – ${euros(max)}`, tone: 'paid' }
}

/** Compact label for cards ("Gratuit", "Dès 12 €", "" when unknown). */
export function formatPriceShort(p: PriceInfo): string {
  const { label, tone } = formatPrice(p)
  if (tone === 'unknown') return ''
  if (tone === 'free') return label
  if (label.includes('–')) return `Dès ${label.split(' –')[0]} €`
  return label
}

/**
 * Some sources keep a cancelled event published and only say it in the text
 * ("ANNULÉ – …", "Annulé en raison des intempéries"). Same rule as the SQL
 * filter at ingestion (scrapers/utils/titles.py).
 */
export function looksCancelled(title: string, shortDesc?: string | null): boolean {
  const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  return fold(title).includes('annule') || fold(shortDesc ?? '').trimStart().startsWith('annule')
}

export function formatDistance(km: number | null | undefined): string | null {
  if (km == null) return null
  if (km < 1) return `${Math.max(1, Math.round((km * 1000) / 50) * 50)} m`
  return `${km.toFixed(km < 10 ? 1 : 0).replace('.', ',')} km`
}

/** "1er arr." / "11e arr." */
export function formatArrondissement(arr: string | null | undefined): string | null {
  if (!arr) return null
  return `${arr} arr.`
}

export function pluralize(n: number, one: string, many: string): string {
  return `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`
}

/** Human, non-technical name for a data source. */
export const SOURCE_LABELS: Record<string, string> = {
  paris_opendata: 'Que faire à Paris (Ville de Paris)',
  openagenda: 'OpenAgenda',
  eventbrite: 'Eventbrite',
  allocine: 'AlloCiné',
  infoconcert: 'Infoconcert',
  parisjazzclub: 'Paris Jazz Club',
  parismusees: 'Paris Musées',
  lebonbon: 'Le Bonbon',
  billetreduc: 'BilletRéduc',
  fnacspectacles: 'Fnac Spectacles',
  theatreonline: 'TheatreOnline',
  offi: 'Offi',
  timeout: 'Time Out Paris',
  sortiraparis: 'Sortir à Paris',
  shotgun: 'Shotgun',
  dice: 'DICE',
  meetup: 'Meetup',
  mapado: 'Mapado',
  bandsintown: 'Bandsintown',
  newmorning: 'New Morning',
  quefaire_paris: 'Que faire à Paris',
  paris_fr: 'paris.fr',
}

/** « sur Ticketmaster », « sur le site officiel du lieu ». */
export const sourceNamed = (source: string): string => sourceLabel(source).replace(/^site officiel/, 'le site officiel')

export function sourceLabel(source: string): string {
  // venue_* sources are the venue's own website ("Venue Lacigale" meant nothing to readers).
  if (source.startsWith('venue_')) return SOURCE_LABELS[source] ?? 'site officiel du lieu'
  return SOURCE_LABELS[source] ?? source.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Only http(s) URLs are rendered as links. */
export function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/** « 38,50 € », « 12 € » : le prix exact, centimes compris quand il y en a. */
export function formatEuros(cents: number): string {
  const v = cents / 100
  return `${Number.isInteger(v) ? v : v.toFixed(2).replace('.', ',')}\u00a0€`
}

/**
 * Prix d'une carte de sortie : « Gratuit », « dès 38,50 € », « 25 € », et
 * « Prix sur la billetterie » quand on ne le connaît pas (jamais « 0 € »).
 */
export function cardPrice(p: PriceInfo): { label: string; tone: PriceTone; from: string | null } {
  const { tone } = formatPrice(p)
  if (tone === 'free') return { label: p.priceCondition === 'consommation' ? 'Gratuit, conso obligatoire' : p.priceCondition === 'chapeau' ? 'Au chapeau' : 'Gratuit', tone, from: null }
  if (tone === 'unknown') return { label: 'Prix sur la billetterie', tone, from: null }
  const min = Math.min(p.priceMin || p.priceMax, p.priceMax || p.priceMin)
  const max = Math.max(p.priceMin, p.priceMax)
  const from = formatEuros(min)
  return { label: `${min < max || p.priceFrom ? 'dès ' : ''}${from}${p.priceGroup ? ' pour le groupe' : ''}`, tone, from }
}

/** Espaces insécables du français : jamais un guillemet ou un « ! » seul à la ligne. */
export function typo(s: string): string {
  return s.replace(/«\s*/g, '«\u00a0').replace(/\s*»/g, '\u00a0»').replace(/ (?=[!?:;€])/g, '\u00a0')
}
