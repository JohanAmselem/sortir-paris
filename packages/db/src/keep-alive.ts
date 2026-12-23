/**
 * Vercel met la fonction en pause dès que la réponse est rendue. Une lecture encore en
 * cours (page qui a abandonné, cache renouvelé en arrière-plan) laissait alors sa
 * transaction ouverte, et sa place prise sur la base : pannes du 22 et du 23/12/2026.
 * waitUntil garde la fonction éveillée jusqu'à la fin de la lecture. Hors Vercel
 * (local, build, tests) : sans effet. Même accès que le paquet @vercel/functions.
 */
type VercelContext = { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined }

export function keepAlive<T>(promise: Promise<T>): Promise<T> {
  const context = (globalThis as Record<symbol, unknown>)[Symbol.for('@vercel/request-context')] as VercelContext | undefined
  // L'erreur reste pour l'appelant : ici on attend seulement la fin.
  context?.get?.()?.waitUntil?.(promise.then(() => undefined, () => undefined))
  return promise
}

/** Lecture partie trop tard : la page a déjà abandonné, inutile d'occuper la base. */
export class StaleReadError extends Error {
  constructor(waitedMs: number) {
    super(`read skipped: waited ${waitedMs}ms for a connection`)
    this.name = 'StaleReadError'
  }
}

export function assertFresh(queuedAt: number, ms: number, now = Date.now()): void {
  if (now - queuedAt > ms) throw new StaleReadError(now - queuedAt)
}
