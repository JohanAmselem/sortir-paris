/** « Tes lieux et tes artistes » : les nouvelles dates de ce qu'une personne suit. PUR. */
import type { CardEvent } from '../events/types'
import { artistKey } from '../artists'
import type { Follow, FollowKind } from '../follows'

/** Un lieu (`id` : son numéro) ou un artiste (`id` : sa clé, lib/artists.ts). */
export interface LetterFollow {
  kind: FollowKind
  id: string
  label: string
  /** Un membre a marqué ses nouveautés comme vues à cet instant (ISO). */
  seenAt?: string | null
  /** Numéro de la ligne dans « Mes artistes » et « Mes lieux », pour la retirer (membres). */
  row?: string
}

export interface NewDate {
  event: CardEvent
  /** Entrée au catalogue (ISO). */
  addedAt: string
}

/** Nouvelles dates par lieu ou artiste, clé `followId`. */
export type NewDates = Map<string, NewDate[]>
export const followId = (f: Pick<LetterFollow, 'kind' | 'id'>) => `${f.kind}:${f.id}`

/** Une ligne de GET /api/follows, telle que la lettre la montre. */
export function asLetterFollow(f: Pick<Follow, 'id' | 'kind' | 'venueId' | 'term' | 'label'>): LetterFollow {
  return { kind: f.kind, id: f.kind === 'venue' ? (f.venueId ?? '') : artistKey(f.term ?? ''), label: f.label, row: f.id }
}

/** Sans compte : au plus tant de lieux, et autant d'artistes. */
export const MAX_LETTER_FOLLOWS = 30
/** Première lettre : ce qui a été annoncé depuis 30 jours. */
export const FIRST_LETTER_DAYS = 30
/** Jamais au-delà, même après une longue pause (la lettre mensuelle couvre 35 jours au plus). */
export const MAX_LOOKBACK_DAYS = 36

/**
 * Un artiste au nom d'un seul mot, trouvé dans un titre : écrit comme un nom, avec sa majuscule, ou en tête du titre.
 * Sans ça, suivre « Air » faisait remonter « Nouvel An sur un air de jazz ! ». En plusieurs mots, le nom suffit.
 */
export function writtenAsName(title: string, key: string): boolean {
  if (key.includes(' ')) return true
  const words = title.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const shouted = title === title.toUpperCase()
  return words.some((w, i) => artistKey(w) === key && (i === 0 || (!shouted && w[0] !== w[0].toLowerCase())))
}

/** Depuis quand une date est « nouvelle » : la dernière lettre reçue, sinon 30 jours. */
export function newSince(lastIssue: string | null, now: Date): Date {
  const first = now.getTime() - FIRST_LETTER_DAYS * 86400_000
  if (!lastIssue) return new Date(first)
  return new Date(Math.max(Date.parse(`${lastIssue}T09:00:00Z`), now.getTime() - MAX_LOOKBACK_DAYS * 86400_000))
}

/** À tour de rôle, la date la plus proche de chacun : un lieu très actif ne cache pas les autres. */
export function followedDates(follows: LetterFollow[], dates: NewDates, since: Date, now: Date, max: number): CardEvent[] {
  const queues = follows.map((f) => {
    const from = Math.max(since.getTime(), f.seenAt ? Date.parse(f.seenAt) : 0)
    const list = (dates.get(followId(f)) ?? [])
      .filter((d) => Date.parse(d.addedAt) > from && !d.event.soldOut && Date.parse(d.event.endDate ?? d.event.startDate) > now.getTime())
      .sort((a, b) => a.event.startDate.localeCompare(b.event.startDate))
    return { label: f.label, list }
  })
  const out: CardEvent[] = []
  const seen = new Set<string>()
  while (out.length < max && queues.some((q) => q.list.length)) {
    for (const q of queues) {
      let d = q.list.shift()
      while (d && seen.has(d.event.id)) d = q.list.shift()
      if (!d || out.length >= max) continue
      seen.add(d.event.id)
      out.push({ ...d.event, reason: `Tu suis ${q.label}` })
    }
  }
  return out
}
