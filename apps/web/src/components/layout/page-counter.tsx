'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

/** Dernière page comptée depuis l'arrivée sur le site ; oubliée à la fermeture de l'onglet. */
let derniere: string | null = null
let precedente: string | null = null

const refusee = () => (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true

/** La page lue avant celle-ci, pour savoir d'où part une inscription ; rien si le visiteur refuse la mesure. */
export const pagePrecedente = () => (refusee() ? null : precedente)

/** Compte un clic sur « Réserver ». Seul le numéro de la sortie part : la billetterie se lit en base. */
export function compterReservation(sortie: string) {
  if (refusee() || typeof navigator.sendBeacon !== 'function') return
  navigator.sendBeacon('/api/mesure', JSON.stringify({ reservation: sortie, automate: navigator.webdriver === true || undefined }))
}

/**
 * Compte la page vue (lib/mesure.ts) : l'adresse de la page, le site d'où l'on vient, la campagne. Ni cookie
 * ni stockage dans le navigateur ; le signal « Global Privacy Control » est respecté.
 */
export function PageCounter() {
  const page = usePathname()
  useEffect(() => {
    if (page === derniere) return
    const arrivee = derniere === null
    precedente = derniere
    derniere = page
    if (refusee() || typeof navigator.sendBeacon !== 'function') return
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
