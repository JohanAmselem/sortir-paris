/**
 * Fautes de frappe sur les genres et les mots courants du catalogue (« consert » →
 * « concert »). Seulement quand la recherche ne donne rien, et toujours dit à l'écran.
 * Un nom d'artiste n'est jamais corrigé ici : la page pose la question.
 * Pur : liste fermée, aucune IA.
 */
import { foldText } from '../events/fold'
import { searchTokens } from './tokens'

const COMMON = (
  'concert concerts théâtre expo expos exposition expositions cinéma film films spectacle spectacles danse humour festival festivals ' +
  'atelier ateliers visite visites conférence conférences soirée soirées musée musées galerie peinture sculpture photo photographie ' +
  'jazz rock metal techno electro house reggae soul funk blues salsa disco punk rap classique opéra chanson musique piano orgue guitare violon ' +
  'cirque magie magicien cabaret ballet comédie comédien impro improvisation orchestre quatuor symphonie gospel flamenco tango ' +
  'marionnettes vernissage brocante marché dégustation karaoké yoga gratuit gratuite enfant enfants famille'
).split(' ')

const DICTIONARY = COMMON.map((word) => ({ word, key: foldText(word), sound: sound(foldText(word)) }))
const KNOWN = new Set(DICTIONARY.map((d) => d.key))

/** « tekno » et « techno », « jass » et « jazz » : écrits autrement, dits pareil. */
function sound(s: string): string {
  return s
    .replace(/ch|ck|qu|k|q/g, 'c')
    .replace(/ph/g, 'f')
    .replace(/h/g, '')
    .replace(/y/g, 'i')
    .replace(/z/g, 's')
    .replace(/(.)\1+/g, '$1')
    .replace(/(?<=..)e?s?$/, '')
}

/** Lettres à changer, ajouter, retirer ou inverser pour passer d'un mot à l'autre. */
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + same)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

function closest(token: string): string | null {
  if (token.length < 3 || KNOWN.has(token) || /\d/.test(token)) return null
  const mine = sound(token)
  // Court = une seule lettre d'écart, et la même première lettre : « bar » ne devient pas « rap ».
  const max = token.length >= 7 ? 2 : 1
  let best: { word: string; score: number } | null = null
  for (const { word, key, sound: theirs } of DICTIONARY) {
    const n = editDistance(token, key)
    const alike = token.length >= 4 && mine.length >= 2 && mine === theirs
    if (!alike && (n > max || (token.length <= 5 && (token[0] !== key[0] || key.length < 4)))) continue
    const score = n - (alike ? 1.5 : 0) + (token[0] === key[0] ? 0 : 0.5)
    if (!best || score < best.score) best = { word, score }
  }
  return best?.word ?? null
}

export interface Correction {
  from: string
  to: string
  /** La recherche entière, avec le mot corrigé. */
  q: string
}

/** Le premier mot à corriger, ou null. Les mots inconnus à côté restent tels quels. */
export function correctTypo(q: string): Correction | null {
  for (const token of searchTokens(q)) {
    const to = closest(token)
    if (!to) continue
    const from = q.split(/\s+/).find((w) => foldText(w).replace(/[^a-z0-9-]/g, '') === token)
    if (from) return { from, to, q: q.split(/\s+/).map((w) => (w === from ? to : w)).join(' ') }
  }
  return null
}
