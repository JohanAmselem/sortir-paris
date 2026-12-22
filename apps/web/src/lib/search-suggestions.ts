/**
 * Suggestions de la recherche du site (pur) : artistes d'abord, puis lieux,
 * catégories et sorties. Les artistes mènent à l'Agenda, qui comprend les dates.
 */
import { foldText } from './events/fold'
import { GENRES } from './tastes'

export interface SearchSuggestions {
  venues: Array<{ name: string; slug: string; area: string | null }>
  categories: Array<{ label: string; href: string }>
  events: Array<{ title: string; href: string; venue: string | null }>
}

/** Le nom commence par ce qui est tapé, sauf si c'est un style de musique (« jazz », « rock »). */
export function isNamed(name: string, foldedQuery: string): boolean {
  if (foldText(name).trim() === foldedQuery) return true
  if (GENRES.some((g) => new RegExp(g.pattern).test(foldedQuery))) return false
  return foldText(name).startsWith(foldedQuery)
}

export type SearchKind = 'artist' | 'venue' | 'category' | 'event'
export type SearchItem = { key: string; href: string; label: string; detail: string | null; kind: SearchKind }

/**
 * `typed` : ce que la personne a tapé. Les artistes passent devant quand l'un
 * d'eux commence ainsi (« ang » → Angèle) ; sinon les sorties d'abord : pour
 * « jazz », on veut des concerts, pas « Jazzbois ».
 */
export function suggestionItems(artists: Array<{ key: string; name: string; dates: number }>, s: SearchSuggestions, typed = ''): SearchItem[] {
  const q = foldText(typed).trim()
  const exact = !q || artists.some((a) => isNamed(a.name, q))
  const people = [
    ...artists.slice(0, 3).map((a) => ({
      key: `a-${a.key}`,
      href: `/agenda?q=${encodeURIComponent(a.name)}`,
      label: a.name,
      detail: `${a.dates} date${a.dates > 1 ? 's' : ''}`,
      kind: 'artist' as const,
    })),
  ]
  const rest = [
    ...s.venues.slice(0, 3).map((v) => ({ key: `v-${v.slug}`, href: `/lieux/${v.slug}`, label: v.name, detail: v.area, kind: 'venue' as const })),
    ...s.categories.slice(0, 2).map((c) => ({ key: `c-${c.href}`, href: c.href, label: c.label, detail: 'Catégorie', kind: 'category' as const })),
  ]
  const outings = s.events.slice(0, 4).map((e) => ({ key: `e-${e.href}`, href: e.href, label: e.title, detail: e.venue, kind: 'event' as const }))
  return exact ? [...people, ...rest, ...outings] : [...outings, ...rest, ...people]
}
