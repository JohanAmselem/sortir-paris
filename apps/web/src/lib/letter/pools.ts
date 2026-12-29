/**
 * Réserves de sorties de la lettre et de « Pour toi ». Une requête par catégorie
 * ou par style, partagée par tous les abonnés d'un envoi : 10 ou 10 000 abonnés
 * coûtent le même nombre de lectures. « Pour toi » passe par le cache du site, la lettre non.
 */
import 'server-only'
import { queryEvents, queryEventsNow } from '@/lib/events/query'
import { MUSIC_CATEGORIES } from '@/lib/tastes'
import type { EventQuery } from '@/lib/events/types'
import type { LetterPools, Pool } from './compose'
import { letterWindows } from './schedule'

/** Lectures simultanées : le pool de connexions sert aussi les visiteurs. */
const PARALLEL = 4

function queryFor(key: string): EventQuery {
  const [kind, slug] = key.split(':')
  if (kind === 'genre') return { categories: MUSIC_CATEGORIES, genres: [slug] }
  if (kind === 'family') return { intents: ['en-famille'], excludeCategories: ['cinema'] }
  return { categories: [slug] }
}

export interface LoadedPool extends Pool {
  /** Listes dont la lecture a échoué (jamais confondu avec « rien à proposer »). */
  failed: string[]
}

export async function loadPool(keys: string[], base: EventQuery, read = queryEvents): Promise<LoadedPool> {
  const out: LoadedPool = { lists: {}, failed: [] }
  const todo = [...new Set(keys)]
  const worker = async () => {
    for (let key = todo.shift(); key; key = todo.shift()) {
      try {
        out.lists[key] = (await read({ ...base, ...queryFor(key), limit: base.limit ?? 60 })).events
      } catch (err) {
        console.error('[letter] pool failed', key, err)
        out.lists[key] = []
        out.failed.push(key)
      }
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker))
  return out
}

/** Seulement ce qu'une source a confirmé depuis moins de 7 jours. */
const FRESH_DAYS = 7
const YEAR_KEYS = /^(cat:(concerts|festivals|spectacles|theatre|danse|expos|sport)|genre:)/

export async function loadLetterPools(keys: string[], now: Date): Promise<{ pools: LetterPools; failed: string[] }> {
  const w = letterWindows(now)
  const fresh: EventQuery = { seenWithinDays: FRESH_DAYS, bookable: true, sort: 'relevance' }
  const week = await loadPool(keys, { ...fresh, when: w.week, excludeOngoing: false, withImage: true, limit: 100 }, queryEventsNow)
  const month = await loadPool(keys, { ...fresh, when: w.month, excludeOngoing: true, limit: 60 }, queryEventsNow)
  const year = await loadPool(keys.filter((k) => YEAR_KEYS.test(k)), { ...fresh, when: w.year, excludeOngoing: true, signatureOnly: true, limit: 40 }, queryEventsNow)
  const ending = await loadPool(keys, { ...fresh, runsOnly: true, ongoingOnly: true, runsEndingWithinDays: 14, limit: 40 }, queryEventsNow)
  return { pools: { week, month, year, ending }, failed: [...week.failed, ...month.failed, ...year.failed, ...ending.failed] }
}
