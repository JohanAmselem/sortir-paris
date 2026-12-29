/**
 * L'affiche d'une sortie sans photo : deux mots utiles, chacun entier sur sa ligne,
 * à la taille que la largeur permet (« Croisière / Dîner », jamais « CROISIÈR / E »). Pur.
 */
import { foldText } from './events/fold'

/** Trop courts ou trop vagues pour dire de quoi il s'agit. */
const EMPTY = new Set(
  'avec dans pour sans sous chez vers entre cette leur leurs nous vous elle elles sont etre plus tout tous toute toutes the and avant apres depuis'.split(' ')
)

export function posterWords(title: string): string[] {
  const words = title
    .replace(/[«»"“”()[\]|:;,!?…]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[-–—·/.'’]+|[-–—·/.'’]+$/g, ''))
    .filter((w) => /[\p{L}\p{N}]/u.test(w))
  // « 20H30 » n'est pas un mot utile, « 1984 » oui.
  const useful = words.filter((w) => w.length > 3 && !EMPTY.has(foldText(w)) && !/^\d{1,2}h/i.test(w))
  return (useful.length ? useful : words).slice(0, 2)
}

/** Largeur moyenne d'un caractère gras, en part de sa taille. */
const CHAR = 0.62

/** Taille en part de la largeur du cadre (unité `cqw`) pour que le mot tienne sur une ligne. */
export const wordSize = (word: string): number => Math.floor((100 / (Math.max(word.length, 4) * CHAR)) * 10) / 10
