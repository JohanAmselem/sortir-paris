/**
 * Mesure des visites, sans cookie ni stockage dans le navigateur : des nombres par jour (packages/db/sql/0016).
 * Rien de ce qu'un visiteur saisit n'arrive en base : pages connues, provenances et appareils de listes fermées.
 */
import { createHash } from 'crypto'
import type { CritereChange } from './api-v2/contract'
import { JUNO_ADS, JUNO_PLACES } from './juno'

export const ROBOT_UA =
  /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|whatsapp|telegram|discord|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python-requests|httpclient|go-http|axios|node-fetch/i

/**
 * Un robot qui se présente comme un navigateur : l'agent « compatible; », ou Chrome sur un ordinateur Linux. Relevé du
 * 28/12/2026 : 123 pages sur 203, presque toutes lues depuis des centres de données. Les rares vrais Chrome sous Linux
 * partent avec eux ; Firefox sous Linux, Chromebook et Android restent comptés.
 */
export function robotDeguise(ua: string): boolean {
  return /\bcompatible;/i.test(ua) || /\bX11;[^)]*\bLinux\b[^)]*\).*\bChrome\//.test(ua)
}

const PAGES = new Set([
  '/', '/ce-soir', '/ce-week-end', '/gratuit', '/agenda', '/carte', '/lieux', '/instagram', '/trois-choix', '/alertes-concerts',
  '/newsletter', '/newsletter/gerer', '/mes-sorties', '/compte', '/compte/artistes', '/compte/parametres', '/login', '/on-y-va/nouveau',
  '/confidentialite', '/mentions-legales', '/suppression-compte', '/alertes/desinscription',
])
/** Les pages qui portent un nom de sortie, de lieu ou de date : l'adresse est gardée si elle en a la forme. */
const FICHES = /^\/(agenda|categories|evenements|films|lieux|oeuvres|paris)(\/[a-z0-9_-]{1,120}){1,2}$/

/** L'adresse à compter ; `null` pour ce qui ne se compte pas (l'admin). Un lien personnel perd son jeton. */
export function pageMesuree(chemin: unknown): string | null {
  if (typeof chemin !== 'string' || !chemin.startsWith('/') || chemin.length > 2000) return null
  const page = chemin.split(/[?#]/)[0].replace(/(.)\/+$/, '$1')
  if (/^\/(admin|api)(\/|$)/.test(page)) return null
  if (PAGES.has(page) || (FICHES.test(page) && page.length <= 160)) return page
  if (page.startsWith('/on-y-va/')) return '/on-y-va'
  return 'autres_pages'
}

/** Les inscriptions se rangent parmi les provenances, sous ce préfixe : « compte:/films/naza ». */
export const COMPTE = 'compte:'

/** Les clics sur « Réserver » aussi, par billetterie : « billet:billetreduc.com ». */
export const BILLET = 'billet:'

/** Les gestes qui mènent à une décision aussi (MSR-001) : « geste:partage_prepare:amis ». Une liste fermée, aucun texte. */
export const GESTE = 'geste:'
export type Geste = 'recherche_vide' | 'critere_change' | 'trois_idees' | 'sortie_gardee' | 'partage_prepare' | 'lettre_commencee' | 'lettre_terminee' | 'pub_juno_clic' | 'pub_juno_masquee'
/** Par pub et par emplacement : « mariage_accueil ». */
const PUBS = JUNO_ADS.flatMap((ad) => JUNO_PLACES.map((place) => `${ad}_${place}`))
const GESTES: Record<Geste, readonly string[]> = {
  recherche_vide: ['agenda'],
  critere_change: ['prix', 'date', 'genre', 'lieu', 'heure', 'texte'] satisfies CritereChange[],
  trois_idees: ['0', '1', '2', '3'],
  sortie_gardee: ['site', 'appli'],
  partage_prepare: ['lien', 'amis', 'appli'],
  lettre_commencee: ['site'],
  lettre_terminee: ['site'],
  pub_juno_clic: PUBS,
  pub_juno_masquee: PUBS,
}

/** « geste:critere_change:prix », ou `null` si le geste ou son détail ne sont pas dans la liste. */
export function gesteMesure(geste: unknown, detail: unknown): string | null {
  if (typeof geste !== 'string' || typeof detail !== 'string' || !Object.hasOwn(GESTES, geste)) return null
  return GESTES[geste as Geste].includes(detail) ? `${GESTE}${geste}:${detail}` : null
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
/** La sortie réservée ; le nom de la billetterie est ensuite lu en base, jamais reçu du navigateur. */
export const sortieReservee = (id: unknown): string | null => (typeof id === 'string' && UUID.test(id) ? id.toLowerCase() : null)

/** « https://www.billetreduc.com/x » devient « billetreduc.com ». */
export function billetterie(adresse: unknown): string | null {
  if (typeof adresse !== 'string' || !/^https?:\/\//i.test(adresse)) return null
  try {
    return new URL(adresse).hostname.replace(/^www\./, '').slice(0, 100) || null
  } catch {
    return null
  }
}

/** La page d'où part une inscription : celle où l'on revient ensuite, sinon celle lue juste avant la connexion. */
export function pageInscription(retour: string, precedente: unknown): string {
  return (retour === '/' ? null : pageMesuree(retour)) ?? pageMesuree(precedente) ?? 'origine_inconnue'
}

/** Dans l'ordre : Gmail et Gemini passent avant le moteur de recherche Google. */
const SITES: Array<[RegExp, string]> = [
  [/(^|\.)(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|mail\.yahoo\.com)$|^com\.google\.android\.gm$/, 'email'],
  [/(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|chat\.mistral\.ai)$/, 'ia'],
  [/(^|\.)google\.[a-z.]+$|^com\.google\.android\.googlequicksearchbox$/, 'google'],
  [/(^|\.)bing\.com$/, 'bing'],
  [/(^|\.)duckduckgo\.com$/, 'duckduckgo'],
  [/(^|\.)qwant\.com$/, 'qwant'],
  [/(^|\.)ecosia\.org$/, 'ecosia'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'facebook'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, 'x'],
]
const CAMPAGNES = new Set(['google', 'instagram', 'facebook', 'tiktok', 'youtube', 'linkedin', 'email'])

/** D'où vient la visite, ramené à une liste fermée : campagne marquée, site d'origine, ou accès direct. */
export function provenance(hote: unknown, campagne: unknown, notreHote: string): string {
  if (typeof campagne === 'string' && campagne.trim()) {
    const c = campagne.trim().toLowerCase()
    return c === 'newsletter' || c === 'mail' ? 'email' : CAMPAGNES.has(c) ? c : 'campagne'
  }
  if (typeof hote !== 'string' || !hote) return 'direct'
  const h = hote.toLowerCase()
  if (h.replace(/^www\./, '') === notreHote.toLowerCase().replace(/^www\./, '')) return 'interne'
  return SITES.find(([motif]) => motif.test(h))?.[1] ?? 'autre_site'
}

export function appareil(ua: string): 'mobile' | 'tablette' | 'ordinateur' {
  if (/ipad|tablet|android(?!.*mobile)/i.test(ua)) return 'tablette'
  return /mobi|iphone|android/i.test(ua) ? 'mobile' : 'ordinateur'
}

/** « ios 2.0.0 », ou `null` si ce n'est pas l'appli qui parle. */
export function versionAppli(systeme: unknown, version: unknown): string | null {
  if (systeme !== 'ios' && systeme !== 'android') return null
  return typeof version === 'string' && /^\d{1,3}(\.\d{1,3}){1,2}$/.test(version) ? `${systeme} ${version}` : null
}

/** Ce qui part en base à la place de l'adresse IP ; la base y mêle la clé du jour, puis l'oublie. */
export function empreinte(ip: string, ...reste: string[]): string {
  return createHash('sha256').update([ip, ...reste].join('|')).digest('hex')
}
