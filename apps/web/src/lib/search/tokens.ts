/**
 * Mots cherchés dans un texte libre. Pur : partagé par la requête, la lecture de
 * la recherche et l'appli.
 */
import { foldText } from '../events/fold'

/** Mots de liaison : jamais cherchés, quelle que soit leur longueur. */
const STOP_WORDS = new Set(
  (
    'a au aux avec ce ces dans de des du en et je la le les mon ma mes ou par pas pour quelque chose sur un une veux voudrais ' +
    'cherche ce soir paris sortir sortie truc il on tu se sa si ne ni es ai va qu'
  ).split(' ')
)

/** Search words matched as whole words (music genres; see events/search-synonyms.ts). */
const WHOLE_WORD_TOKENS = new Set([
  'metal', 'metalcore', 'rock', 'punk', 'hardcore', 'jazz', 'blues', 'rap', 'techno', 'electro', 'house',
  'reggae', 'ska', 'soul', 'funk', 'folk', 'rnb', 'disco', 'salsa', 'grunge', 'emo', 'indie',
])

const words = (q: string) =>
  foldText(q)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

/** Les mots réellement cherchés. Deux lettres suffisent (« DJ », « U2 ») ; une seule est ignorée. */
export function searchTokens(q: string): string[] {
  return words(q)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t) && /[a-z0-9]/.test(t))
    .slice(0, 6)
}

/** « M », « 6 » : trop court pour être cherché, et ce n'est pas un mot de liaison (« à », « y », « l' »). */
export function tooShort(q: string): string[] {
  return q
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((w) => /^[a-z0-9]$/.test(foldText(w)) && !['a', 'y', 'l', 'd'].includes(foldText(w)))
}

/**
 * Comment chercher un mot. Les genres et les mots de deux lettres se cherchent en
 * mots entiers (« metal » ne trouve pas « Métallos », « dj » pas « Djadel ») ;
 * deux chiffres peuvent être collés à un nom (« 38 » → « 38Riv »).
 */
export function tokenMatch(t: string): { op: 'like' | '~'; pattern: string } {
  if (/^\d{2}$/.test(t)) return { op: '~', pattern: `\\m${t}(?![0-9])` }
  if (t.length === 2 || WHOLE_WORD_TOKENS.has(t)) return { op: '~', pattern: `\\m${t}\\M` }
  return { op: 'like', pattern: `%${t}%` }
}
