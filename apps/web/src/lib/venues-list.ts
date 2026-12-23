/** Filtre de la page « Les lieux ». PUR, testé. */
import { foldText } from './events/fold'
import { ARRONDISSEMENTS } from './events/taxonomy'

export const VENUES_PER_PAGE = 50
export const OUTSIDE = 'Hors Paris'

const norm = (s: string) => foldText(s).replace(/[^a-z0-9]+/g, ' ').trim()

/** Tous les mots tapés doivent se trouver dans le nom ; l'ordre reçu (activité) est gardé. */
export function filterVenues<T extends { name: string; arrondissement: string | null }>(list: T[], f: { q: string; arr: string | null }): T[] {
  const words = norm(f.q).split(' ').filter(Boolean)
  return list.filter((v) => {
    const inParis = !!v.arrondissement && ARRONDISSEMENTS.includes(v.arrondissement)
    if (f.arr && (f.arr === OUTSIDE ? inParis : v.arrondissement !== f.arr)) return false
    const name = norm(v.name)
    return words.every((w) => name.includes(w))
  })
}
