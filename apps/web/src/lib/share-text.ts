/**
 * Le texte envoyé avec le lien d'une sortie : titre, date complète, lieu et prix.
 * La date est écrite en entier (« Lundi 28 décembre, 20 h »), jamais « ce soir » :
 * le message sera peut-être lu demain. Pur, partagé avec l'appli.
 */
import { formatPrice, formatPriceShort, type PriceInfo } from './format'
import { formatHour } from './agenda-view'
import { formatLongDay, isLongRun, type EventTiming } from './paris-time'

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const toDate = (d: Date | string) => (d instanceof Date ? d : new Date(d))

/** « Lundi 28 décembre · 20 h », « Jusqu'au dimanche 25 avril 2027 ». Toujours vrai, quel que soit le jour de lecture. */
export function lastingWhen(e: EventTiming, now: Date = new Date(), separator = ' · '): string {
  const start = toDate(e.startDate)
  const day = (d: Date) => formatLongDay(d, now).replace(/ 1 (?=\p{Ll})/u, ' 1er ')
  if (isLongRun(e) && e.endDate) {
    const end = day(toDate(e.endDate))
    return start <= now ? `Jusqu’au ${end}` : `Du ${day(start)} au ${end}`
  }
  return upper(day(start)) + (e.timeKnown === false ? '' : `${separator}${formatHour(start)}`)
}

type Shared = EventTiming & PriceInfo & { title: string; venue?: { name: string; arrondissement?: string | null; city?: string | null } | null }

/** Trois lignes au plus, sans station, budget ni nom de personne. */
export function eventShareText(e: Shared, now: Date = new Date()): string {
  const price = formatPrice(e).tone === 'free' ? 'gratuit' : formatPriceShort(e).toLowerCase()
  const where = e.venue ? [e.venue.name, e.venue.arrondissement ?? e.venue.city].filter(Boolean).join(', ') : ''
  return [e.title, lastingWhen(e, now, ', '), [where, price].filter(Boolean).join(' · ')].filter(Boolean).join('\n')
}
