import { formatHour, premier } from '../agenda-view'
import { formatLongDay } from '../paris-time'
import { sourceLabel } from '../format'

/**
 * État du billet, tel que la billetterie l'a publié (CAT-001). Pur : partagé site, API et tests.
 * Règle : on n'écrit jamais « places disponibles », et une lecture trop vieille ne vaut plus rien.
 */
export type TicketState = 'sold_out' | 'on_sale' | 'unknown'

/** L'import relit chaque jour ; au-delà, il est en panne ou la source s'est tue. */
export const TICKET_MAX_AGE_DAYS = 5
/** Deux contrôles ratés, espacés : le lien de billetterie est mort (CAT-010). */
export const LINK_DEAD_AFTER = 2

const fresh = (at: string | null | undefined, now: Date) => !!at && now.getTime() - new Date(at).getTime() <= TICKET_MAX_AGE_DAYS * 86400_000

export interface TicketInfo {
  state: TicketState
  /** Quand la source l'a dit (complet), ou quand la fiche a été relue (en vente). */
  seenAt: string | null
  source: string | null
}

export function freshTicket(ticket: TicketInfo, lastSeenAt: string | null, now: Date): TicketState {
  if (ticket.state === 'sold_out') return fresh(ticket.seenAt, now) ? 'sold_out' : 'unknown'
  if (ticket.state === 'on_sale') return fresh(lastSeenAt, now) ? 'on_sale' : 'unknown'
  return 'unknown'
}

/** « de La Cigale », « du Palais des Congrès », « du Grand Rex » (Le Grand Rex), « d'Accor Arena ». */
export function ofVenue(name: string): string {
  if (/^Le\s/i.test(name)) return `du ${name.slice(3)}`
  if (/^Les\s/i.test(name)) return `des ${name.slice(4)}`
  if (/^(théâtre|palais|centre|musée|stade|zénith|studio|grand|petit|nouveau|cirque|casino|parc|jardin|château|club|café|cabaret|conservatoire|forum|gymnase|carreau|couvent|temple|bataclan|duc)(\s|$)/i.test(name)) return `du ${name}`
  return /^[aeiouyéèêàâîôû]/i.test(name) ? `d’${name}` : `de ${name}`
}

/** « au Café de la Danse », « à La Cigale », « à l’Olympia » ; `null` quand l'article n'est pas sûr. */
export function atVenue(name: string): string | null {
  if (/^L[’']/i.test(name)) return `à l’${name.slice(2)}`
  const of = ofVenue(name)
  if (of.startsWith('du ')) return `au ${of.slice(3)}`
  if (of.startsWith('des ')) return `aux ${of.slice(4)}`
  if (/^La\s/i.test(name)) return `à la ${name.slice(3)}`
  if (/^(salle|maison|philharmonie|cité|comédie|fondation|péniche|scène|seine)(\s|$)/i.test(name)) return `à la ${name}`
  return null
}

/** « Vu le 28 décembre sur Ticketmaster » (FIC-003) : lu à cette date, pas garanti. */
export function sourceSeen(lastSeenAt: string | null, now: Date): string | null {
  return lastSeenAt ? `Vu le ${premier(formatLongDay(new Date(lastSeenAt), now)).replace(/^\S+ /, '')} sur` : null
}

/** « Vu le 28 décembre à 15 h 58 sur le site de La Cigale » : qui le dit, et quand. */
export function soldOutSeen(ticket: TicketInfo, venueName: string | null | undefined, now: Date): string | null {
  if (!ticket.seenAt) return null
  const at = new Date(ticket.seenAt)
  // « Complet » vérifié à la main depuis la page de contrôle (CAT-009).
  if (ticket.source === 'hand') return `Vérifié par nous le ${premier(formatLongDay(at, now)).replace(/^\S+ /, '')} à ${formatHour(at)}`
  const by = ticket.source?.startsWith('venue_') ? (venueName ? `le site ${ofVenue(venueName)}` : 'le site du lieu') : ticket.source ? sourceLabel(ticket.source) : 'la billetterie'
  return `Vu le ${premier(formatLongDay(at, now)).replace(/^\S+ /, '')} à ${formatHour(at)} sur ${by}`
}

/** La prochaine séance encore proposée : jamais la même séance publiée par une autre source. */
export function nextOpenDate<T extends { startDate: string; ticketState: TicketState }>(dates: T[], start: string): T | undefined {
  return dates.find((d) => d.ticketState !== 'sold_out' && Math.abs(new Date(d.startDate).getTime() - new Date(start).getTime()) > 3600_000)
}

/** Disponibilité pour les moteurs de recherche (SEO-001) : absente quand on ne sait pas. */
export function schemaAvailability(state: TicketState): { availability?: string } {
  if (state === 'sold_out') return { availability: 'https://schema.org/SoldOut' }
  if (state === 'on_sale') return { availability: 'https://schema.org/InStock' }
  return {}
}
