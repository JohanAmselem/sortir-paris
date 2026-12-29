/** Le résumé montré par Google sous le titre d'une fiche : quand, où, combien (SEO-002). Invisible sur la page. */
import { formatHour, premier } from './agenda-view'
import { upcomingSessions } from './events/sessions'
import { atVenue } from './events/ticket'
import { cardPrice } from './format'
import { effectiveEnd, formatLongDay, isLongRun, parisISODate } from './paris-time'
import type { EventDetail } from './events/detail'

const END = 'Horaires, accès et billetterie sur Paname Club.'
/** Au-delà, Google coupe la phrase. */
const SHOWN = 160

type Source = Pick<EventDetail, 'startDate' | 'endDate' | 'timeKnown' | 'sessions' | 'daysKnown' | 'sessionMinutes' | 'category' | 'venue' | 'status' | 'isFree' | 'priceMin' | 'priceMax' | 'priceStatus' | 'priceFrom' | 'priceGroup' | 'priceCondition'>

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** « à La Cigale, Paris 18e » */
function place(v: Source['venue']): string {
  if (!v) return ' à Paris'
  const city = v.arrondissement ? `Paris ${v.arrondissement}` : v.city || 'Paris'
  // « Théâtre Public de Montreuil » dit déjà la ville.
  const town = !v.arrondissement && v.name.toLowerCase().includes(city.toLowerCase()) ? '' : `, ${city}`
  // « à La Cigale » : le nom garde sa majuscule. Sans article sûr, le nom seul : « Lundi 28 décembre à 20 h, Sunside ».
  const at = /^La\s/.test(v.name) ? `à ${v.name}` : atVenue(v.name)
  return at ? ` ${at}${town}` : `, ${v.name}${town}`
}

function when(e: Source, now: Date): string {
  const at = (d: Date) => premier(formatLongDay(d, now)) + (e.timeKnown ? ` à ${formatHour(d)}` : '')
  const start = new Date(e.startDate)
  const end = e.endDate ? new Date(e.endDate) : null
  const expo = e.category?.slug === 'expos'
  const ahead = expo ? [] : upcomingSessions(e, now)
  if (ahead.length) return at(ahead[0])
  if (end && isLongRun(e)) return start > now ? `du ${premier(formatLongDay(start, now))} au ${premier(formatLongDay(end, now))}` : `jusqu’au ${premier(formatLongDay(end, now))}`
  return at(start)
}

/** `null` pour une sortie passée ou annulée : son résumé reste celui d'avant. */
export function searchSummary(e: Source, now = new Date()): string | null {
  const ahead = e.category?.slug === 'expos' ? [] : upcomingSessions(e, now)
  if (e.status === 'cancelled' || e.status === 'expired' || (effectiveEnd(e) < now && !ahead.length)) return null
  const others = new Set(ahead.slice(1).map(parisISODate).filter((d) => d !== parisISODate(ahead[0]))).size
  const price = cardPrice(e)
  const facts = [
    `${cap(when(e, now))}${place(e.venue)}.`,
    others ? `${others} autre${others > 1 ? 's' : ''} date${others > 1 ? 's' : ''}.` : null,
    price.tone === 'unknown' ? null : `${cap(price.label)}.`,
  ].filter(Boolean).join(' ').replace(/\u00a0/g, ' ')
  return facts.length + END.length < SHOWN ? `${facts} ${END}` : facts
}
