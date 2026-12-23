'use client'

import { usePathname } from 'next/navigation'

/**
 * Sur Vercel, l'accueil régénéré en arrière-plan se rend avec le chemin « /index » ;
 * le navigateur, lui, lit « / ». L'en-tête différait donc entre les deux et React
 * reconstruisait toute la page (erreur #418). Un seul nom pour l'accueil, partout.
 */
export const sitePath = (pathname: string | null) => (!pathname || pathname === '/index' ? '/' : pathname)

export const useSitePath = () => sitePath(usePathname())
