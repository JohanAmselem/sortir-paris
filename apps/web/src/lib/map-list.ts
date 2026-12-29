/**
 * La liste sous la carte (CAR-003) et sans la carte (CAR-002) : des sorties triées par heure.
 * Tout le tri par zone se fait sur l'appareil : ni la zone regardée ni la station choisie ne partent. Pur.
 */
import { dayKeyOf, dayLabel, formatHour, monthTitle } from './agenda-view'

/** Une ligne, telle que /api/map/list l'envoie. */
export interface MapRow {
  slug: string
  title: string
  /** Début (ISO), ou prochaine séance. */
  start: string
  timeKnown?: boolean
  /** Fin de la séance en cours quand la source la donne (ISO). */
  until?: string
  /** « dès 17 € », « Gratuit », « Prix inconnu », « Complet ». */
  price: string
  tone?: 'free' | 'unknown'
  venue: string
  area?: string
  lat: number
  lng: number
}

export interface MapRows {
  rows: MapRow[]
  /** La période contient plus de sorties que la liste n'en porte. */
  more: boolean
}

export type ListTab = 'outings' | 'cinema'

export interface Box {
  west: number
  south: number
  east: number
  north: number
}

export interface Around {
  lat: number
  lng: number
  km: number
}

/** Les sorties de la zone regardée, ou autour d'un point. Calculé sur l'appareil. */
export function rowsIn(rows: MapRow[], zone: Box | Around | null): MapRow[] {
  if (!zone) return rows
  if ('km' in zone) return rows.filter((r) => Math.hypot((r.lat - zone.lat) * 111.32, (r.lng - zone.lng) * 111.32 * Math.cos((zone.lat * Math.PI) / 180)) <= zone.km)
  return rows.filter((r) => r.lat >= zone.south && r.lat <= zone.north && r.lng >= zone.west && r.lng <= zone.east)
}

/** Autour d'une station : à pied, une vingtaine de minutes. */
export const STATION_KM = 1.5

/** Ce que la liste demande au serveur : les filtres de la carte, séparés en « Sorties » et « Cinéma ». */
export function listParams(filters: URLSearchParams, tab: ListTab): URLSearchParams {
  const p = new URLSearchParams(filters)
  if (p.get('cat')) return p
  if (tab === 'cinema') {
    p.delete('xcat')
    p.set('cat', 'cinema')
  } else p.set('xcat', 'cinema')
  return p
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** « Ce soir, par heure », « Février 2027, par date ». */
export function listTitle(when: string, now: Date): string {
  const names: Record<string, string> = { tonight: 'Ce soir', tomorrow: 'Demain', weekend: 'Ce week-end', week: 'Les 7 prochains jours', month: 'Les 30 prochains jours' }
  if (names[when]) return `${names[when]}, par ${when === 'tonight' || when === 'tomorrow' ? 'heure' : 'date'}`
  if (/^\d{4}-\d{2}-\d{2}$/.test(when)) return `${dayLabel(when, now).replace(/^(Aujourd’hui|Demain), .*/, '$1')}, par heure`
  if (/^\d{4}-\d{2}$/.test(when)) return `${cap(monthTitle(when, now))}, par date`
  return 'Période choisie, par date'
}

/** L'heure d'une ligne. Jamais une heure supposée : « En cours » ou « Heure à vérifier ». */
export function rowTime(r: MapRow, now: Date): string {
  const start = new Date(r.start)
  if (start <= now) return r.until && new Date(r.until) > now ? `Jusqu’à ${formatHour(new Date(r.until))}` : 'En cours'
  return r.timeKnown ? formatHour(start) : 'Heure à vérifier'
}

export interface RowGroup {
  key: string
  /** Null quand la période tient en un jour : le titre l'a déjà dit. */
  label: string | null
  rows: MapRow[]
}

/** Par jour puis par heure ; dans un jour, les heures à vérifier après les autres ; ce qui a commencé, à la fin. */
export function groupRows(rows: MapRow[], now: Date, oneDay: boolean): RowGroup[] {
  const groups = new Map<string, MapRow[]>()
  for (const r of rows) {
    const start = new Date(r.start)
    const key = start <= now ? 'en-cours' : dayKeyOf(start)
    const g = groups.get(key)
    if (g) g.push(r)
    else groups.set(key, [r])
  }
  const order = (a: MapRow, b: MapRow) => Number(!a.timeKnown) - Number(!b.timeKnown) || a.start.localeCompare(b.start)
  return [...groups]
    .sort(([a], [b]) => Number(a === 'en-cours') - Number(b === 'en-cours') || a.localeCompare(b))
    .map(([key, list]) => ({ key, label: key === 'en-cours' ? 'Déjà commencé' : oneDay ? null : dayLabel(key, now), rows: [...list].sort(order) }))
}

export const isOneDay = (when: string): boolean => when === 'tonight' || when === 'tomorrow' || /^\d{4}-\d{2}-\d{2}$/.test(when)
