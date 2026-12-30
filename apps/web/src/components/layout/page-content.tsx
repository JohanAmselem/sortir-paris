'use client'

import { use } from 'react'

let received: Promise<void> | null = null

/** Rien à attendre sur le serveur, ni en passant d'une page à l'autre : seulement à l'ouverture. */
function pageReceived(): Promise<void> | null {
  if (typeof document === 'undefined' || document.readyState !== 'loading') return null
  return (received ??= new Promise((done) => document.addEventListener('DOMContentLoaded', () => done(), { once: true })))
}

/**
 * Entre <main> et la page (TEC-003). La page arrive en morceaux. S'il en manque un quand React reprend
 * l'élément qui l'entoure, il perd sa place, jette la page reçue et la redessine (erreur 418). On attend
 * donc le dernier morceau. Rien n'est retardé : sans lui, React ne pouvait pas finir.
 */
export function PageContent({ children }: { children: React.ReactNode }) {
  const wait = pageReceived()
  if (wait) use(wait)
  return children
}
