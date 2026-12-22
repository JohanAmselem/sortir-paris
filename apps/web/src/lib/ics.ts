/** Agenda au format iCalendar (RFC 5545). PUR, testé. */
import { effectiveEnd, isLongRun, parisISODate } from './paris-time'
import type { CardEvent } from './events/types'

export interface IcsItem {
  event: CardEvent
  /** « J'y vais » = confirmé ; gardée = provisoire. */
  going: boolean
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
const day = (d: Date) => parisISODate(d).replace(/-/g, '')

/** Lignes de 75 octets au plus, sans couper un caractère accentué. */
export function foldLine(line: string): string {
  const out: string[] = []
  let cur = ''
  let size = 0
  for (const ch of line) {
    const n = Buffer.byteLength(ch)
    if (size + n > (out.length ? 74 : 75)) {
      out.push(cur)
      cur = ''
      size = 0
    }
    cur += ch
    size += n
  }
  out.push(cur)
  return out.join('\r\n ')
}

export function buildIcs(items: IcsItem[], opts: { url: (e: CardEvent) => string; now: Date }): string {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Paname Club//Mes sorties//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Mes sorties · Paname Club', 'X-WR-TIMEZONE:Europe/Paris', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
  ]
  for (const { event: e, going } of items) {
    const start = new Date(e.startDate)
    const run = isLongRun(e)
    let when: string[]
    let title = e.title
    if (run || !e.timeKnown) {
      // Une expo de trois mois ne barre pas l'agenda : on note son dernier jour.
      const d = run && e.endDate ? new Date(e.endDate) : start
      if (run) title = `Dernier jour : ${e.title}`
      when = [`DTSTART;VALUE=DATE:${day(d)}`, `DTEND;VALUE=DATE:${day(new Date(d.getTime() + 86400_000))}`]
    } else {
      when = [`DTSTART:${stamp(start)}`, `DTEND:${stamp(effectiveEnd(e))}`]
    }
    lines.push(
      'BEGIN:VEVENT', `UID:${e.id}@panameclub.fr`, `DTSTAMP:${stamp(opts.now)}`, ...when, `SUMMARY:${esc(going ? title : `${title} (gardée)`)}`,
      ...(e.venue ? [`LOCATION:${esc([e.venue.name, e.venue.arrondissement ? `Paris ${e.venue.arrondissement}` : e.venue.city].filter(Boolean).join(', '))}`] : []),
      `URL:${opts.url(e)}`, `DESCRIPTION:${esc(opts.url(e))}`, `STATUS:${going ? 'CONFIRMED' : 'TENTATIVE'}`, 'TRANSP:' + (run || !going ? 'TRANSPARENT' : 'OPAQUE'), 'END:VEVENT'
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}
