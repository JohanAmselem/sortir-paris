'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

/** Dernière page comptée depuis l'arrivée sur le site ; oubliée à la fermeture de l'onglet. */
let derniere: string | null = null

/**
 * Compte la page vue (lib/mesure.ts) : l'adresse de la page, le site d'où l'on vient, la campagne. Ni cookie
 * ni stockage dans le navigateur ; le signal « Global Privacy Control » est respecté.
 */
export function PageCounter() {
  const page = usePathname()
  useEffect(() => {
    if (page === derniere) return
    const arrivee = derniere === null
    derniere = page
    const gpc = (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl
    if (gpc === true || typeof navigator.sendBeacon !== 'function') return
    let referent: string | null = null
    try {
      if (arrivee && document.referrer) referent = new URL(document.referrer).hostname
    } catch {}
    const campagne = arrivee ? new URLSearchParams(window.location.search).get('utm_source') : null
    // Vrai quand un programme pilote le navigateur ; absent du signal sinon.
    const automate = navigator.webdriver === true || undefined
    navigator.sendBeacon('/api/mesure', JSON.stringify(arrivee ? { page, referent, campagne, automate } : { page, interne: true, automate }))
  }, [page])
  return null
}
