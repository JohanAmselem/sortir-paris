/**
 * La liste sous la carte (CAR-003) et sans la carte (CAR-002) : des sorties triées par heure.
 * Tout le tri par zone se fait sur l'appareil : ni la zone regardée ni la station choisie ne partent. Pur.
 */
import { dayKeyOf, dayLabel, formatHour, monthTitle } from './agenda-view'
import { resolveWindow } from './paris-time'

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

/** « 114 sorties dans cette zone ». Pas de total quand la liste s'arrête avant la fin de la période. */
export function countLine(n: number, tab: ListTab, more: boolean, place: string): string {
  if (more) return `${tab === 'cinema' ? 'Séances' : 'Sorties'} ${place}`
  return `${n.toLocaleString('fr-FR')} ${tab === 'cinema' ? 'séance' : 'sortie'}${n > 1 ? 's' : ''} ${place}`
}

/** La barre repliée de la carte : quand ses pastilles réunissent sorties et cinéma, elle le dit. */
export function zoneLine(n: number, both: boolean): string {
  if (!both) return countLine(n, 'outings', false, 'dans cette zone')
  return `${n.toLocaleString('fr-FR')} ${n > 1 ? 'sorties et séances' : 'sortie ou séance'} dans cette zone`
}

/**
 * Un panneau couvre le bas de la carte : la zone encore visible au-dessus. `covered` : la part couverte, de 0 à 1.
 */
export function boxAbove(box: Box, covered: number): Box {
  return { ...box, south: box.north - (box.north - box.south) * (1 - covered) }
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

/**
 * Par jour puis par heure ; dans un jour, les heures à vérifier après les autres ; ce qui a commencé, à la fin.
 * Une sortie qui se rejoue n'a parfois qu'une séance connue, avant la période choisie : « Demain » ne montre pas
 * l'heure de ce soir, il dit de vérifier.
 */
export function groupRows(rows: MapRow[], now: Date, when: string): RowGroup[] {
  const from = resolveWindow(when, now)?.start
  const first = from && from > now ? dayKeyOf(from) : ''
  const groups = new Map<string, MapRow[]>()
  for (const r of rows) {
    const start = new Date(r.start)
    const day = dayKeyOf(start)
    const key = start <= now ? 'en-cours' : day < first ? 'a-verifier' : day
    const row = key === 'a-verifier' ? { ...r, timeKnown: undefined } : r
    const g = groups.get(key)
    if (g) g.push(row)
    else groups.set(key, [row])
  }
  const last = (k: string) => (k === 'en-cours' ? 2 : k === 'a-verifier' ? 1 : 0)
  const label = (k: string) => (k === 'en-cours' ? 'Déjà commencé' : k === 'a-verifier' ? 'Séances à vérifier' : isOneDay(when) ? null : dayLabel(k, now))
  const order = (a: MapRow, b: MapRow) => Number(!a.timeKnown) - Number(!b.timeKnown) || a.start.localeCompare(b.start)
  return [...groups].sort(([a], [b]) => last(a) - last(b) || a.localeCompare(b)).map(([key, list]) => ({ key, label: label(key), rows: [...list].sort(order) }))
}

export const isOneDay = (when: string): boolean => when === 'tonight' || when === 'tomorrow' || /^\d{4}-\d{2}-\d{2}$/.test(when)
