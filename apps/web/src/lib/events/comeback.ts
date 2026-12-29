/**
 * Sur une sortie passée, la prochaine date du même artiste d'abord (FIC-009). Pur : site, API et tests.
 */
import { formatHour, premier } from '../agenda-view'
import { artistKey } from '../artists'
import { formatLongDay } from '../paris-time'
import { atVenue } from './ticket'

export interface Comeback {
  /** « C’était le 21 décembre. » */
  lead: string
  /** « De retour vendredi 19 mars à 20 h, au Café de la Danse. » */
  rest: string
  slug: string
}

/**
 * L'artiste de la fiche, quand il est identifié sans doute possible : le seul artiste lié, ou celui dont
 * le nom est tout le titre. Un nom d'un seul mot dans un titre ne suffit pas (homonymes).
 */
export function soleArtist(title: string, linked: Array<{ key: string }>): { key: string; linked: boolean } | null {
  const key = artistKey(title)
  if (linked.some((a) => a.key === key)) return { key, linked: true }
  if (linked.length === 1) return { key: linked[0].key, linked: true }
  return !linked.length && key.includes(' ') ? { key, linked: false } : null
}

export function comebackView(start: string, next: { slug: string; startDate: string; timeKnown: boolean; venueName: string | null }, now: Date): Comeback {
  const day = (iso: string) => premier(formatLongDay(new Date(iso), now))
  const at = next.venueName ? (atVenue(next.venueName) ?? next.venueName) : null
  return {
    lead: `C’était le ${day(start).replace(/^\S+ /, '')}.`,
    // « Il » ou « elle » : on ne sait pas, on ne devine pas.
    rest: `De retour ${day(next.startDate)}${next.timeKnown ? ` à ${formatHour(new Date(next.startDate))}` : ''}${at ? `, ${at}` : ''}.`,
    slug: next.slug,
  }
}
