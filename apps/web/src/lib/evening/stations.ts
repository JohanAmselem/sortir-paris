/**
 * Stations de métro, RER, train et tram de Paris et de la proche banlieue.
 * Source : Île-de-France Mobilités, « Gares et stations du réseau ferré
 * d'Île-de-France », Licence Ouverte 2.0. La position de la personne ne quitte
 * jamais son appareil : c'est lui qui trouve la station la plus proche.
 */
import { foldText } from '../events/fold'
import raw from './stations.json'

export interface Station {
  slug: string
  name: string
  lat: number
  lng: number
}

export const STATIONS: Station[] = (raw as unknown as Array<[string, string, number, number]>).map(([slug, name, lat, lng]) => ({ slug, name, lat, lng }))
const BY_SLUG = new Map(STATIONS.map((s) => [s.slug, s]))

export const stationBySlug = (slug: string | null | undefined): Station | null => BY_SLUG.get(slug ?? '') ?? null

const key = (s: string) =>
  foldText(s.replace(/œ/gi, 'oe'))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** La station qui porte exactement ce nom (« chatelet », « Châtelet »). */
export function exactStation(text: string): Station | null {
  const k = key(text)
  if (!k) return null
  const exact = BY_SLUG.get(k)
  if (exact) return exact
  // « L'Onde », « Créteil-L'Échat » : la liste officielle colle parfois les mots.
  const glued = k.replaceAll('-', '')
  return STATIONS.find((x) => x.slug.replaceAll('-', '') === glued) ?? null
}

/** « chatelet », « Châtelet » → la station ; sinon la seule dont le nom commence ainsi. */
export function findStation(text: string): Station | null {
  const k = key(text)
  if (!k) return null
  const same = exactStation(text)
  if (same) return same
  if (k.length < 3) return null
  const starts = STATIONS.filter((s) => s.slug.startsWith(k + '-') || s.slug.startsWith(k))
  if (starts.length) return starts.sort((a, b) => a.slug.length - b.slug.length)[0]
  const holds = STATIONS.filter((s) => `-${s.slug}-`.includes(`-${k}-`))
  return holds.length === 1 ? holds[0] : null
}

/** Pendant qu'on écrit : d'abord les noms qui commencent ainsi, puis ceux qui portent ce mot. */
export function suggestStations(text: string, max = 5): Station[] {
  const k = key(text)
  if (k.length < 2) return []
  const short = (a: Station, b: Station) => a.slug.length - b.slug.length || a.slug.localeCompare(b.slug)
  const starts = STATIONS.filter((s) => s.slug.startsWith(k)).sort(short)
  const holds = STATIONS.filter((s) => !s.slug.startsWith(k) && s.slug.includes(`-${k}`)).sort(short)
  return [...starts, ...holds].slice(0, max)
}

export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = (a.lat - b.lat) * 111.32
  const dLng = (a.lng - b.lng) * 111.32 * Math.cos((a.lat * Math.PI) / 180)
  return Math.hypot(dLat, dLng)
}

/** La station la plus proche, à moins de 5 km. */
export function nearestStation(pos: { lat: number; lng: number }): Station | null {
  let best: Station | null = null
  let km = 5
  for (const s of STATIONS) {
    const d = kmBetween(pos, s)
    if (d < km) [best, km] = [s, d]
  }
  return best
}
