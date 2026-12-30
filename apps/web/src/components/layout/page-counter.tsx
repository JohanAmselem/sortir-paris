'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import type { CritereChange } from '@/lib/api-v2/contract'
import type { JunoAd, JunoPlace } from '@/lib/juno'

/** Dernière page comptée depuis l'arrivée sur le site ; oubliée à la fermeture de l'onglet. */
let derniere: string | null = null
let precedente: string | null = null
/** Ce qui est déjà compté sur la page affichée : garder, retirer puis garder ne compte qu'une fois. */
const faits = new Set<string>()

const refusee = () => (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true

/** La page lue avant celle-ci, pour savoir d'où part une inscription ; rien si le visiteur refuse la mesure. */
export const pagePrecedente = () => (refusee() ? null : precedente)

function envoyer(corps: Record<string, unknown>) {
  if (refusee() || typeof navigator.sendBeacon !== 'function') return
  // Vrai quand un programme pilote le navigateur ; absent du signal sinon.
  navigator.sendBeacon('/api/mesure', JSON.stringify({ ...corps, automate: navigator.webdriver === true || undefined }))
}

function uneFois(cle: string): boolean {
  if (faits.has(cle)) return false
  faits.add(cle)
  return true
}

/** Compte un clic sur « Réserver », une fois par sortie et par page vue. Seul le numéro de la sortie part : la billetterie se lit en base. */
export function compterReservation(sortie: string) {
  if (uneFois(`reserver:${sortie}`)) envoyer({ reservation: sortie })
}

/** Sortie gardée, une fois par sortie et par page vue. Laquelle ne part pas. */
export function compterGardee(sortie: string) {
  if (uneFois(`garder:${sortie}`)) envoyer({ geste: 'sortie_gardee', detail: 'site' })
}

/** Message de partage préparé, une fois par page vue. Rien ne dit s'il a été envoyé. */
export function compterPartage(sorte: 'lien' | 'amis') {
  if (uneFois(`partage:${sorte}`)) envoyer({ geste: 'partage_prepare', detail: sorte })
}

/** Trois choix : le nombre d'idées trouvées, à chaque demande. Ni la station, ni le budget. */
export function compterIdees(nombre: number) {
  envoyer({ geste: 'trois_idees', detail: String(Math.min(nombre, 3)) })
}

/** Le questionnaire de la lettre : première question passée, puis inscription demandée. Ni les goûts, ni l'adresse. */
export function compterLettre(geste: 'lettre_commencee' | 'lettre_terminee') {
  if (uneFois(geste)) envoyer({ geste, detail: 'site' })
}

/** Une pub pour Juno ouverte ou masquée, une fois par page vue et par endroit : laquelle et où, jamais la page. */
export function compterPub(geste: 'pub_juno_clic' | 'pub_juno_masquee', pub: JunoAd, ou: JunoPlace) {
  if (uneFois(`${geste}:${ou}`)) envoyer({ geste, detail: `${pub}_${ou}` })
}

/** Un critère changé d'un geste, une fois par liste de propositions. Le type seul : « prix », pas le montant. */
export function compterCritere(critere: CritereChange, liste: string) {
  if (uneFois(`critere:${liste}`)) envoyer({ geste: 'critere_change', detail: critere })
}

/** Placé dans une page sans résultat : une recherche vide de plus. Le texte cherché ne part pas. */
export function EmptySearchCounter() {
  useEffect(() => envoyer({ geste: 'recherche_vide', detail: 'agenda' }), [])
  return null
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
    faits.clear()
    let referent: string | null = null
    try {
      if (arrivee && document.referrer) referent = new URL(document.referrer).hostname
    } catch {}
    const campagne = arrivee ? new URLSearchParams(window.location.search).get('utm_source') : null
    envoyer(arrivee ? { page, referent, campagne } : { page, interne: true })
  }, [page])
  return null
}
