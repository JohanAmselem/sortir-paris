/** Une ligne de « Proposer à des amis » : l'heure, le titre, puis le jour s'il n'est pas aujourd'hui, le lieu et le prix. Pur. */
import { formatHour } from './agenda-view'
import type { CardEvent } from './events/types'
import { cardPrice, typo } from './format'
import { formatLongDay, isLongRun } from './paris-time'

export interface ProposeItem {
  id: string
  time: string | null
  title: string
  line: string
  /** Séance proposée, quand la sortie se joue plusieurs jours : elle est écrite dans le lien. */
  at?: string
}

type Source = Pick<CardEvent, 'id' | 'title' | 'startDate' | 'endDate' | 'timeKnown' | 'priceMin' | 'priceMax' | 'priceStatus' | 'isFree' | 'priceFrom' | 'priceGroup' | 'session'> & { venue: { name: string } | null }

export function proposeItem(e: Source, now: Date = new Date()): ProposeItem {
  const start = new Date(e.startDate)
  const run = isLongRun(e) && !e.session
  const price = cardPrice(e)
  const sameDay = formatLongDay(start, now) === formatLongDay(now, now)
  return {
    id: e.id,
    ...(e.session ? { at: start.toISOString() } : {}),
    time: run || !e.timeKnown ? null : formatHour(start),
    title: typo(e.title),
    line: [run || sameDay ? null : formatLongDay(start, now), e.venue?.name, price.tone === 'unknown' ? null : price.label.charAt(0).toLowerCase() + price.label.slice(1)].filter(Boolean).join(' · '),
  }
}
