/** Goûts choisis sans compte, gardés sur cet appareil seulement. */
import { cleanTastes, EMPTY_TASTES, type Tastes } from './tastes'

const KEY = 'paname:gouts'

export function readLocalTastes(): Tastes {
  try {
    return cleanTastes(JSON.parse(window.localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return EMPTY_TASTES
  }
}

export function writeLocalTastes(t: Tastes): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(t))
  } catch {
    // Navigation privée : tant pis, « Pour toi » ne s'affichera pas.
  }
}
