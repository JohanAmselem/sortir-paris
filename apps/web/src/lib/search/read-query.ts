/**
 * Ce qu'une phrase de recherche contient en plus des mots : prix, arrondissement,
 * heure, station, et ce qu'on ne sait pas prendre en compte (à dire, jamais à taire).
 * « théâtre 11e moins de 20 euros » → théâtre · 11e · 20 € au plus.
 *
 * Pur (aucun import serveur), sans IA : même réponse à chaque fois, sans panne.
 * Les dates restent lues par ./when-text, les genres par ../events/search-synonyms.
 */
import { foldText } from '../events/fold'
import { normalizeArrondissement } from '../events/taxonomy'
import { exactStation, findStation, type Station } from '../evening/stations'

export type HourKind = 'after' | 'before' | 'around'
export interface HourFilter {
  kind: HourKind
  /** Minutes depuis minuit, heure de Paris. */
  minutes: number
}

/** Un bout de phrase qu'on n'a pas pris en compte, et quoi faire à la place. */
export interface IgnoredText {
  text: string
  hint: string
}

export interface ReadQuery {
  /** Ce qu'il reste à lire (mots, dates), tel que tapé. Null quand il ne reste rien. */
  rest: string | null
  arrondissements: string[]
  maxPrice: number | null
  hour: HourFilter | null
  station: Station | null
  ignored: IgnoredText[]
  /** Au moins un critère lu. */
  found: boolean
}

/** Distance autour d'une station nommée. */
export const STATION_RADIUS_KM = 1.5

const AGE_HINT = 'Peu de lieux donnent un âge. Vérifie-le sur la fiche avant de partir.'
const PEOPLE_HINT = 'Les lieux ne disent pas combien de places il reste.'
const HOUR_HINT = 'Écris « vers », « après » ou « avant » devant l’heure.'
const PLACE_HINT = 'On connaît les stations de métro, de RER et de tram, par exemple « près de Bastille ».'
export const SHORT_HINT = 'Il faut au moins deux lettres.'

const MONTH = /^(janv|fev|mars|avr|mai|juin|juil|aout|sept|oct|nov|dec)/

/** Après « 11e », un de ces mots montre qu'on parle bien du quartier (pas de « 3e symphonie »). */
const AFTER_ARR = new Set(
  (
    'et ou arrondissement paris ce demain aujourd week-end weekend cette lundi mardi mercredi jeudi vendredi samedi dimanche gratuit gratuite gratuits ' +
    'concert concerts expo expos exposition expositions theatre spectacle spectacles danse cinema film films soiree soirees atelier ateliers visite visites ' +
    'conference conferences humour jazz rock rap electro techno metal pop classique opera enfant enfants famille en pres'
  ).split(' ')
)

/** Des stations qui sont d'abord des villes ou des pays : « Vacances à Rome » est un titre. */
const NOT_WITH_A = new Set(['rome', 'liege', 'crimee', 'argentine', 'danube', 'europe'])

/** Le texte tapé, sa forme repliée, et ce qui a déjà été lu. */
class Reader {
  private readonly raw: string
  private readonly map: number[] = []
  private text = ''

  constructor(raw: string) {
    this.raw = raw.normalize('NFC')
    for (let i = 0; i < this.raw.length; i++) {
      const f = /['’]/.test(this.raw[i]) ? ' ' : foldText(this.raw[i])
      for (const c of f) {
        this.text += /\s/.test(c) ? ' ' : c
        this.map.push(i)
      }
    }
  }

  exec(re: RegExp): RegExpExecArray | null {
    return re.exec(this.text)
  }

  /** Le texte à partir d'une position (ce qui a été lu y est remplacé par \u0000). */
  from(start: number): string {
    return this.text.slice(start)
  }

  all(re: RegExp): RegExpExecArray[] {
    return [...this.text.matchAll(re)] as RegExpExecArray[]
  }

  wordAfter(end: number): string | null {
    return /^[\s,]*([a-z0-9-]+)/.exec(this.text.slice(end))?.[1] ?? null
  }

  wordBefore(start: number): string | null {
    return /([a-z0-9-]+)[\s,]*$/.exec(this.text.slice(0, start))?.[1] ?? null
  }

  slice(start: number, end: number): string {
    return this.raw.slice(this.map[start], (this.map[end - 1] ?? this.raw.length - 1) + 1).trim()
  }

  /** Retire le passage lu, en gardant les positions. */
  take(start: number, end: number): string {
    const s = this.slice(start, end)
    this.text = this.text.slice(0, start) + '\u0000'.repeat(end - start) + this.text.slice(end)
    return s
  }

  rest(): string | null {
    const keep = this.raw.split('')
    for (let i = 0; i < this.text.length; i++) if (this.text[i] === '\u0000') keep[this.map[i]] = ' '
    return keep.join('').replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '') || null
  }
}

const span = (m: RegExpExecArray): [number, number] => {
  const lead = m[0].length - m[0].trimStart().length
  return [m.index + lead, m.index + m[0].trimEnd().length]
}

export function readQuery(raw: string): ReadQuery {
  const out: ReadQuery = { rest: raw.trim() || null, arrondissements: [], maxPrice: null, hour: null, station: null, ignored: [], found: false }
  if (!out.rest) return out
  const r = new Reader(raw)

  // 1. Prix : « moins de 20 euros », « 20 € max », « pas cher ».
  const price =
    r.exec(/(?:^|\s)(?:a )?(?:moins de|max(?:imum)?(?: de)?|pas plus de|jusqu a|budget(?: de)?|<)\s*(\d{1,3})\s*(?:€|euros?\b|eur\b|e\b)(?:\s*max(?:imum)?\b)?/) ??
    r.exec(/(?:^|\s)(?:a )?(\d{1,3})\s*(?:€|euros?\b)(?:\s*(?:max(?:imum)?|ou moins)\b)?/)
  if (price && Number(price[1]) > 0) {
    out.maxPrice = Number(price[1])
    r.take(...span(price))
  } else {
    const cheap = r.exec(/(?:^|\s)(?:pas chere?s?|petit budget|bon marche)(?=\s|$)/)
    if (cheap) {
      out.maxPrice = 15
      r.take(...span(cheap))
    }
  }

  // 2. Heure : « après 22 h », « avant 20h30 », « vers minuit ». « à 20 h » seul n'est pas un critère.
  const hour = r.exec(/(?:^|\s)(apres|a partir de|des|avant|vers)\s+(?:(\d{1,2})\s*(?:heures?\b|h|:)\s*(\d{2})?(?![a-z0-9])|(minuit|midi)\b)/)
  if (hour) {
    const h = hour[4] === 'minuit' ? 0 : hour[4] === 'midi' ? 12 : Number(hour[2]) % 24
    const min = Number(hour[3] ?? 0)
    if (Number(hour[2] ?? 0) <= 24 && min < 60) {
      out.hour = { kind: hour[1] === 'avant' ? 'before' : hour[1] === 'vers' ? 'around' : 'after', minutes: h * 60 + min }
      r.take(...span(hour))
    }
  } else {
    const at = r.exec(/(?:^|\s)a\s+([01]?\d|2[0-3])\s*(?:heures?\b|h)\s*(\d{2})?(?![a-z0-9])/)
    if (at) out.ignored.push({ text: r.take(...span(at)), hint: HOUR_HINT })
  }

  // 3. Âge et nombre de personnes : nommés, jamais promis.
  const age = r.exec(/(?:^|\s)(?:de |des |a partir de |pour )?\d{1,2}(?:\s*(?:-|a|et)\s*\d{1,2})?\s*(?:ans|mois)(?=[\s,]|$)/)
  if (age) out.ignored.push({ text: r.take(...span(age)).replace(/^(?:de|des|pour)\s+/i, ''), hint: AGE_HINT })
  const people = r.exec(/(?:^|\s)(?:pour |a )?(?:\d{1,2}|deux|trois|quatre|cinq|six|huit|dix) (?:personnes|places|adultes)(?=[\s,]|$)/)
  if (people) out.ignored.push({ text: r.take(...span(people)).replace(/^(?:pour|à|a)\s+/i, ''), hint: PEOPLE_HINT })

  // 4. Station : seulement après « près de », « autour de » ou « à » (« Nation » et « Opéra » sont aussi des noms de salles).
  const near = r.exec(/(?:^|\s)(pres|autour|proche|a cote)\s+(?:de\s+la|de\s+l|des|du|de|d)\s+/)
  if (near) {
    const [start] = span(near)
    const from = near.index + near[0].length
    const hit = stationAt(r, from, true)
    if (hit) {
      out.station = hit.station
      r.take(start, hit.end)
    } else {
      // « près de moi » : on ne demande pas la position. « près de la Cigale » : le nom reste cherché.
      const me = /^(?:chez )?(?:moi|nous|ici)\b/.exec(r.from(from))
      out.ignored.push({ text: r.take(start, me ? from + me[0].length : from), hint: PLACE_HINT })
    }
  } else {
    for (const m of r.all(/(?:^|\s)a\s+(?=[a-z])/g)) {
      const [start] = span(m)
      const hit = stationAt(r, m.index + m[0].length, false)
      if (!hit || NOT_WITH_A.has(hit.station.slug)) continue
      out.station = hit.station
      r.take(start, hit.end)
      break
    }
  }

  // 5. Arrondissement : « 11e », « dans le 11 », « Paris 11 », « 75011 ».
  for (const m of r.all(/(?:^|[\s,])((?:dans )?le |paris |dans |du |au )?(75(?:0\d{2}|116)|\d{1,2})\s?(er|eme|ieme|e)?(\s+arrondissements?)?(?=[\s,]|$)/g)) {
    const arr = normalizeArrondissement(m[2])
    if (!arr) continue
    const [start, end] = span(m)
    const next = r.wordAfter(end)
    if (next && MONTH.test(next)) continue
    const lead = m[1]?.trim()
    const sure = m[2].length === 5 || Boolean(m[4]) || lead === 'dans le' || lead === 'paris'
    const before = r.wordBefore(start)
    const place = Boolean(m[3]) && (next == null || AFTER_ARR.has(next)) && !['la', 'un', 'une', 'ma', 'sa'].includes(before ?? '')
    if (!sure && !place) continue
    if (!out.arrondissements.includes(arr)) out.arrondissements.push(arr)
    r.take(start, end)
  }

  out.found = Boolean(out.maxPrice != null || out.hour || out.station || out.arrondissements.length || out.ignored.length)
  if (out.found) out.rest = r.rest()
  return out
}

/** La station écrite à cet endroit : le nom le plus long d'abord (« Gare de Lyon » avant « Gare »). */
function stationAt(r: Reader, from: number, loose: boolean): { station: Station; end: number } | null {
  const tail = r.from(from)
  const ends: number[] = []
  const re = /[a-z0-9-]+/g
  for (let m = re.exec(tail); m && ends.length < 6; m = re.exec(tail)) {
    if (/\u0000/.test(tail.slice(0, m.index))) break
    ends.push(m.index + m[0].length)
  }
  for (let i = ends.length - 1; i >= 0; i--) {
    const station = exactStation(tail.slice(0, ends[i]))
    if (station) return { station, end: from + ends[i] }
  }
  if (!loose) return null
  // « près de Montparnasse » : la station qui porte ce mot.
  for (let i = Math.min(ends.length, 3) - 1; i >= 0; i--) {
    const words = tail.slice(0, ends[i])
    if (words.replace(/[^a-z]/g, '').length < 5) continue
    const station = findStation(words)
    if (station) return { station, end: from + ends[i] }
  }
  return null
}

// ── Heure ⇄ adresse et texte ────────────────────────────────────────────────

const PARAM = /^(after|before|around)-([01]\d|2[0-3])([0-5]\d)$/

/** « after-2200 » (paramètre `hour`). */
export function hourToParam(h: HourFilter): string {
  return `${h.kind}-${String(Math.floor(h.minutes / 60)).padStart(2, '0')}${String(h.minutes % 60).padStart(2, '0')}`
}

export function hourFromParam(v: string | null | undefined): HourFilter | null {
  const m = PARAM.exec(v ?? '')
  return m ? { kind: m[1] as HourKind, minutes: Number(m[2]) * 60 + Number(m[3]) } : null
}

const WORD: Record<HourKind, string> = { after: 'après', before: 'avant', around: 'vers' }

/** « après 22 h », « vers 20 h 30 ». */
export function hourLabel(h: HourFilter): string {
  const min = h.minutes % 60
  return `${WORD[h.kind]} ${Math.floor(h.minutes / 60)}\u00a0h${min ? `\u00a0${String(min).padStart(2, '0')}` : ''}`
}
