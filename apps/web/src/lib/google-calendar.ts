import { parisISODate } from './paris-time'

export interface CalendarEntry {
  title: string
  url: string
  location: string
}

const instant = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
const day = (d: Date) => parisISODate(d).replace(/-/g, '')

/** Lien « Calendrier » (Google Agenda). Sans `end`, la journée entière. Pur : serveur et navigateur. */
export function googleCalendarUrl(e: CalendarEntry, start: Date, end: Date | null): string {
  const dates = end ? `${instant(start)}/${instant(end)}` : `${day(start)}/${day(new Date(start.getTime() + 86400_000))}`
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates, details: e.url, location: e.location, ctz: 'Europe/Paris' })}`
}
