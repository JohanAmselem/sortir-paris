/**
 * Les trois pubs pour Juno, l'éditeur du site (PUB-001) : laquelle, où, et le geste qui les masque.
 * Elle dépend de la page et du jour, jamais de la personne. Allumées par `app_flags.pub_juno`.
 */
import { parisISODate } from './paris-time'

export const JUNO_ADS = ['mariage', 'fete', 'studio'] as const
export type JunoAd = (typeof JUNO_ADS)[number]
/** Bas de l'accueil, bas d'une fiche, et une bande dans Ce soir et Agenda. */
export const JUNO_PLACES = ['accueil', 'fiche', 'liste'] as const
export type JunoPlace = (typeof JUNO_PLACES)[number]

export const JUNO: Record<JunoAd, { signature: string; title: string; text: string; short: string; action: string; href: string }> = {
  mariage: {
    signature: 'Juno',
    title: 'Vous vous mariez ?',
    text: 'Photographe, DJ, traiteur, fleurs : tout votre mariage au même endroit, sur un seul devis.',
    short: 'Un seul devis pour tout réunir.',
    action: 'Préparer notre mariage',
    href: 'https://www.wearejuno.fr/mariage',
  },
  fete: {
    signature: 'Juno',
    title: 'Un événement à fêter ?',
    text: 'Anniversaire, baptême, soirée d’entreprise : DJ, magicien, bar à cocktails, sur un seul devis.',
    short: 'DJ, magicien, bar à cocktails.',
    action: 'Composer mon événement',
    href: 'https://www.wearejuno.fr/',
  },
  studio: {
    signature: 'Juno · Le Studio',
    title: 'Nous produisons vos films et vos photos',
    text: 'Publicité, film de marque, portraits : confiez-nous le projet, ou réservez un professionnel.',
    short: 'Confiez-nous le projet entier.',
    action: 'Découvrir Le Studio',
    href: 'https://www.wearejuno.fr/studio',
  },
}

const BY_CATEGORY: Record<string, JunoAd> = {
  concerts: 'fete', soirees: 'fete', festivals: 'fete', danse: 'fete', spectacles: 'fete',
  expos: 'studio', cinema: 'studio', conferences: 'studio',
  theatre: 'mariage', ateliers: 'mariage', visites: 'mariage', sport: 'mariage',
}

/** Une par jour, à tour de rôle, à la date de Paris. */
export const adOfDay = (now: Date): JunoAd => JUNO_ADS[(Date.parse(parisISODate(now)) / 86_400_000) % JUNO_ADS.length]

/** Sur une fiche, celle qui va avec la sortie ; sans catégorie connue, celle du jour. */
export const adFor = (category: string | null | undefined, now: Date): JunoAd =>
  category && Object.hasOwn(BY_CATEGORY, category) ? BY_CATEGORY[category] : adOfDay(now)

/** La bande se place après la 12e sortie, dans une liste qui en compte au moins 20. */
export const LIST_AFTER = 12
export const LIST_MIN = 20

/** La sortie que la bande suit : elle ne change pas quand la liste s'allonge. `null` : liste trop courte. */
export const adAnchor = (ids: readonly string[]): string | null => (ids.length >= LIST_MIN ? ids[LIST_AFTER - 1] : null)

const HIDDEN_MS = 30 * 86_400_000

/** `raw` : le moment où la croix a été touchée. Vrai pendant 30 jours. */
export function adsHidden(raw: string | null, now: number): boolean {
  const at = Number(raw)
  return at > 0 && Math.abs(now - at) < HIDDEN_MS
}
