/**
 * Une recherche suivie : les filtres de l'Agenda, sans date ni position (une
 * alerte vaut pour toutes les dates à venir). Pur, partagé par l'écran et les routes.
 */
import { buildEventParams, parseEventParams } from './events/params'
import { CATEGORY_BY_SLUG, INTENT_BY_SLUG, TOPIC_RULES } from './events/taxonomy'
import { GENRE_BY_SLUG } from './tastes'
import type { EventQuery } from './events/types'

export const MAX_SEARCHES = 10

/** La requête d'une recherche suivie. */
export function savedQuery(params: URLSearchParams | string): EventQuery {
  const q = parseEventParams(new URLSearchParams(params), new Date(), { readDates: true })
  return { ...q, when: null, near: null, station: null, hour: null, weekByDefault: false, ignored: undefined, sort: undefined, cursor: null, runsEndingWithinDays: null, excludeCategories: [] }
}

export function searchLabel(q: EventQuery): string {
  const parts = [
    q.q ? `« ${q.q} »` : null,
    ...(q.categories ?? []).map((c) => (CATEGORY_BY_SLUG[c]?.plural ?? c).toLowerCase()),
    ...(q.genres ?? []).map((g) => (GENRE_BY_SLUG[g]?.label ?? g).toLowerCase()),
    ...(q.topics ?? []).map((t) => (TOPIC_RULES[t]?.label ?? t).toLowerCase()),
    ...(q.intents ?? []).map((i) => (INTENT_BY_SLUG[i]?.label ?? i).toLowerCase()),
    q.free ? 'gratuit' : q.maxPrice != null ? `moins de ${q.maxPrice} €` : null,
    q.arrondissements?.length ? q.arrondissements.join(', ') : q.zone === 'paris' ? 'dans Paris' : q.zone === 'banlieue' ? 'proche banlieue' : null,
  ].filter((p): p is string => Boolean(p))
  const s = parts.join(', ').slice(0, 120)
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * Ce qu'on enregistre, ou null quand c'est trop large (« tous les concerts » : des
 * dizaines de nouveautés par jour). Il faut un mot, un style ou une ambiance, ou deux filtres.
 */
export function searchToSave(params: URLSearchParams | string): { params: string; label: string } | null {
  const q = savedQuery(params)
  const precise = Boolean(q.q) || Boolean(q.genres?.length || q.topics?.length || q.intents?.length)
  const filters = Number(Boolean(q.categories?.length)) + Number(Boolean(q.free) || q.maxPrice != null) + Number(Boolean(q.arrondissements?.length || q.zone))
  if (!precise && filters < 2) return null
  // Les genres devinés d'après le mot (« jazz » → concerts) se redevinent à la lecture.
  const kept = q.impliedCategories ? { ...q, categories: [] } : q
  const s = buildEventParams(kept).toString()
  return s && s.length <= 400 ? { params: s, label: searchLabel(kept) } : null
}
