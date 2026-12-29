/**
 * Places d'une salle, seulement quand on les connaît (TRO-004) : sert à comparer des salles entre
 * elles, jamais à dire « une grande salle » au hasard. Chiffres écrits sur la page Wikipédia en
 * français de chaque salle, relevés le 29/12/2026 ; quand la page en donne plusieurs, le plus petit.
 * Même écriture des motifs que lib/venues-signature.ts.
 */
import { foldVenueName } from './venues-signature'

const CAPACITY: ReadonlyArray<readonly [string, number]> = [
  ['accor ?arena|bercy arena', 16394],
  ['la defense arena|plenitude arena', 30000],
  ['^(le )?zenith( paris| de paris| la villette|$)', 6804],
  ['^(l.)?olympia( |$)', 1772],
  ['^(la )?cigale( |$)', 890],
  ['bataclan', 1694],
  ['^(le )?trianon( |$)', 1091],
  ['elysee.montmartre', 1380],
  ['salle pleyel', 2036],
  ['^casino de paris', 1500],
  ['folies bergere', 1720],
  ['^(le )?grand rex', 2702],
  ['theatre du chatelet', 2036],
  ['opera bastille', 2745],
  ['palais garnier|^(l.)?opera garnier', 1979],
  ['^(le )?point.virgule$', 100],
  ['^(la )?maroquinerie', 500],
  ['^(le )?trabendo', 700],
  ['new morning', 500],
  ['cafe de la danse', 250],
  ['theatre mogador', 1618],
  ['theatre de la porte.saint.martin', 1050],
  ['theatre de l.atelier$', 563],
  ['trois baudets', 200],
  ['^(le )?splendid$', 300],
]
const compiled = CAPACITY.map(([p, n]) => [new RegExp(p), n] as const)

export function venueCapacity(name: string | null | undefined): number | null {
  if (!name) return null
  const folded = foldVenueName(name)
  return compiled.find(([re]) => re.test(folded))?.[1] ?? null
}
