/** Pourquoi une fiche est à vérifier, en clair, et dans quel ordre (CAT-008). Pur. */
import { formatPriceValue, parisDayGap } from './format'

export const DAILY_MAX = 20

export type MotifKey = 'source' | 'link' | 'report' | 'soldout' | 'price' | 'hour' | 'category'
export interface Motif {
  key: MotifKey
  label: string
  detail: string | null
  /** Ce qui a été vu : « c'est juste » ne vaut que tant que cela ne bouge pas. */
  seen: string
}

export interface Suspect {
  startDate: string
  timeKnown: boolean
  longRun: boolean
  priceMin: number
  priceBefore: number | null
  priceChangedAt: string | null
  bookingUrl: string | null
  linkFailures: number
  /** « Complet » affiché en ce moment, et qui le dit. */
  soldOutBy: string | null
  categoryDoubt: boolean
  categorySlug: string | null
  /** Corrections dont la source a changé d'avis : « Prix : tu as gardé 35 €, la source dit 42 €. » */
  sourceChanges: Array<{ field: string; text: string; seen: string }>
  /** Signalements de visiteurs depuis la dernière vérification (IDE-005). */
  reports?: { text: string; last: string } | null
}

/** Les plus graves d'abord : ce qui fait perdre une soirée ou de l'argent. */
const GRAVITY: Record<MotifKey, number> = { link: 7, source: 6, report: 5, soldout: 4, price: 3, hour: 2, category: 1 }
const PRICE_DAYS = 2
/** Plus loin, l'heure n'est souvent pas encore annoncée : la réclamer serait une alerte pour rien. */
const HOUR_DAYS = 30

export function motifsOf(e: Suspect, now: Date): Motif[] {
  const out: Motif[] = []
  if (e.linkFailures > 0)
    out.push({
      key: 'link',
      label: 'lien cassé',
      detail: e.linkFailures === 1 ? 'La billetterie ne trouve plus la page. Un deuxième contrôle suit.' : 'Page introuvable à deux contrôles : la fiche ne sort plus dans nos choix.',
      seen: e.bookingUrl ?? '',
    })
  for (const c of e.sourceChanges) out.push({ key: 'source', label: 'la source a changé', detail: c.text, seen: `${c.field}:${c.seen}` })
  if (e.reports) out.push({ key: 'report', label: 'signalé par un visiteur', detail: e.reports.text, seen: e.reports.last })
  if (e.soldOutBy) out.push({ key: 'soldout', label: 'signalé complet', detail: `Par ${e.soldOutBy}.`, seen: e.soldOutBy })
  if (e.priceChangedAt && e.priceBefore) {
    const days = parisDayGap(new Date(e.priceChangedAt), now)
    if (days <= PRICE_DAYS)
      out.push({
        key: 'price',
        label: days <= 0 ? 'prix changé aujourd’hui' : days === 1 ? 'prix changé hier' : 'prix changé avant-hier',
        detail: `${formatPriceValue(e.priceBefore)} avant, ${formatPriceValue(e.priceMin)} maintenant.`,
        seen: String(e.priceMin),
      })
  }
  if (!e.timeKnown && !e.longRun && parisDayGap(now, new Date(e.startDate)) <= HOUR_DAYS) out.push({ key: 'hour', label: 'heure manquante', detail: null, seen: e.startDate })
  if (e.categoryDoubt) out.push({ key: 'category', label: 'catégorie à vérifier', detail: 'Rangée en concert, mais le texte parle d’humour.', seen: e.categorySlug ?? '' })
  return out.sort((a, b) => GRAVITY[b.key] - GRAVITY[a.key])
}

/** Où la fiche est vue en ce moment. */
export interface Exposure {
  place: 'home' | 'tonight' | 'views'
  /** Rang dans l'accueil ou dans « Ce soir » (0 = premier). */
  rank: number
  views: number
}

export function exposureLabel(x: Exposure): string {
  const views = x.views > 0 ? `${x.views} vue${x.views > 1 ? 's' : ''}` : null
  const place = x.place === 'home' ? 'Sur l’accueil' : x.place === 'tonight' ? 'Dans Ce soir' : null
  return [place, views].filter(Boolean).join(' · ') || 'Peu vue'
}

const PLACE = { home: 0, tonight: 1, views: 2 } as const

/** Accueil, puis Ce soir, puis les plus vues ; dans l'accueil, le motif le plus grave d'abord. */
export function byExposure<T extends { exposure: Exposure; motifs: Motif[] }>(list: T[]): T[] {
  const gravity = (x: T) => GRAVITY[x.motifs[0].key]
  return [...list].sort(
    (a, b) =>
      PLACE[a.exposure.place] - PLACE[b.exposure.place] ||
      (a.exposure.place === 'views' ? b.exposure.views - a.exposure.views : 0) ||
      gravity(b) - gravity(a) ||
      a.exposure.rank - b.exposure.rank ||
      b.exposure.views - a.exposure.views
  )
}
