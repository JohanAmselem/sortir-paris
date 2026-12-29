/**
 * Sorties gardées sans compte (MES-001) : seulement leurs identifiants, dans ce navigateur.
 * À la connexion, elles rejoignent le compte (components/events/saved-ids.tsx).
 */
export const LOCAL_SAVES_KEY = 'pc_gardees'
export const LOCAL_SAVES_MAX = 100
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function readLocalSaves(store: Store): string[] {
  try {
    const v: unknown = JSON.parse(store.getItem(LOCAL_SAVES_KEY) ?? '[]')
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))].slice(-LOCAL_SAVES_MAX) : []
  } catch {
    return []
  }
}

/** Faux si le navigateur refuse d'enregistrer : on ne dit pas « Gardé » pour rien. */
export function writeLocalSave(store: Store, id: string, saved: boolean): boolean {
  if (!ID.test(id)) return false
  const rest = readLocalSaves(store).filter((x) => x !== id)
  try {
    store.setItem(LOCAL_SAVES_KEY, JSON.stringify((saved ? [...rest, id] : rest).slice(-LOCAL_SAVES_MAX)))
    return true
  } catch {
    return false
  }
}

/** Retire ce que le compte a bien reçu ; le reste attend la prochaine visite. */
export function dropLocalSaves(store: Store, ids: string[]): void {
  try {
    const rest = readLocalSaves(store).filter((x) => !ids.includes(x))
    if (rest.length) store.setItem(LOCAL_SAVES_KEY, JSON.stringify(rest))
    else store.removeItem(LOCAL_SAVES_KEY)
  } catch {
    // Rien à nettoyer si le stockage est refusé.
  }
}
