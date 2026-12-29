import { cardPrice, conditionLabel, formatEuros, safeUrl, type PriceInfo } from '../format'

export type EntryMode = 'open' | 'registration' | null
export type ActionKind = 'book' | 'register' | 'info'
export interface EventAction {
  href: string
  kind: ActionKind
  label: 'Réserver' | 'S’inscrire' | 'Voir les infos'
  /** « dès 15 € », « gratuit » : rien sur « Voir les infos ». */
  detail: string | null
}

type Bookable = PriceInfo & { bookingUrl: string | null; sourceUrl: string | null; entryMode: EntryMode; source: string }

/** Agendas et magazines : leur lien mène à un article, pas à un billet, quand aucun prix n'est donné. */
const NOT_A_TICKET_OFFICE = new Set(['paris_opendata', 'openagenda', 'datatourisme', 'parismusees', 'paris_fr', 'quefaire_paris', 'sortiraparis', 'timeout', 'lebonbon', 'meetup'])

/**
 * Le bouton principal de la fiche (FIC-005). Trois boutons seulement : « Réserver » quand il y a un
 * billet, « S'inscrire » quand la source parle d'inscription, « Voir les infos » pour le reste.
 */
export function eventAction(e: Bookable): EventAction | null {
  const booking = safeUrl(e.bookingUrl)
  const href = booking ?? safeUrl(e.sourceUrl)
  if (!href) return null
  const price = cardPrice(e)
  const free = (e.priceStatus ?? (e.isFree ? 'free' : 'paid')) === 'free'
  if (free) return e.entryMode === 'registration' ? { href, kind: 'register', label: 'S’inscrire', detail: 'gratuit' } : { href, kind: 'info', label: 'Voir les infos', detail: null }
  if (!booking || (price.tone === 'unknown' && e.entryMode !== 'registration' && (e.entryMode === 'open' || NOT_A_TICKET_OFFICE.has(e.source)))) return { href, kind: 'info', label: 'Voir les infos', detail: null }
  return { href, kind: 'book', label: 'Réserver', detail: price.tone === 'paid' ? price.label.replace(' pour le groupe', '') : null }
}

/** « 38,50 € à 66 € », « dès 15 € », « Entrée libre », « Prix sur la billetterie » : et ce que ce prix veut dire. */
export function priceFact(e: PriceInfo & { entryMode: EntryMode }): { primary: string; secondary: string | null; tone: 'free' | 'paid' | 'unknown' } {
  const p = cardPrice(e)
  const condition = conditionLabel(e.priceCondition)
  const open = e.entryMode === 'open' ? 'Sans réservation, dans la limite des places' : null
  if (p.tone === 'free') {
    const secondary = [condition, e.entryMode === 'registration' ? 'Sur inscription' : open].filter(Boolean).join('. ') || null
    return { primary: open ? 'Entrée libre' : 'Gratuit', secondary, tone: 'free' }
  }
  if (p.tone === 'unknown') return { primary: open ? 'Entrée libre' : p.label, secondary: condition ?? open, tone: open ? 'free' : 'unknown' }
  const min = Math.min(e.priceMin || e.priceMax, e.priceMax || e.priceMin)
  const max = Math.max(e.priceMin, e.priceMax)
  const range = min < max ? `${formatEuros(min)} à ${formatEuros(max)}` : cardPrice({ ...e, priceGroup: false }).label
  return {
    primary: e.priceGroup ? `${range} pour le groupe` : range,
    secondary: [min === max && e.priceFrom ? 'Le prix dépend du jour et de la place' : null, condition].filter(Boolean).join('. ') || null,
    tone: 'paid',
  }
}
