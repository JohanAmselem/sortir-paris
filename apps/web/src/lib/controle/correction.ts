/** Une correction saisie → les colonnes gardées, et celles que la source peut faire changer (CAT-009). Pur. */
import { parisDate } from '@/lib/paris-time'

export type CorrectionField = 'title' | 'date' | 'venue' | 'price' | 'category' | 'state' | 'address'
export const FIELD_LABEL: Record<CorrectionField, string> = {
  title: 'Titre',
  date: 'Date',
  venue: 'Lieu',
  price: 'Prix',
  category: 'Catégorie',
  state: 'État',
  address: 'Adresse du lieu',
}
export const STATES = { sold_out: 'Complet', on_sale: 'Pas complet', cancelled: 'Annulée', hidden: 'Masquée' } as const
export type StateChoice = keyof typeof STATES

/** « 2027-01-14 » et « 20:30 » à Paris ; null si le jour n'existe pas (31 février). */
function parisWallTime(date: string, time: string): Date | null {
  const [y, m, d] = date.split('-').map(Number)
  const [h, min] = time.split(':').map(Number)
  const real = new Date(Date.UTC(y, m - 1, d))
  return real.getUTCMonth() !== m - 1 || h > 23 || min > 59 ? null : parisDate(y, m, d, h, min)
}

type Row = Record<string, unknown>
export interface Correction {
  /** Colonnes que la base garde. */
  value: Row
  /** Parmi elles, celles qui disent si la source a changé d'avis. */
  watched: string[]
}
export type Parsed = Correction | { error: string }

export function titleCorrection(title: string): Parsed {
  const t = title.replace(/\s+/g, ' ').trim()
  return t.length < 2 || t.length > 300 ? { error: 'Écris un titre de 2 à 300 caractères.' } : { value: { title: t }, watched: ['title'] }
}

/** `date` AAAA-MM-JJ, `time` HH:MM ou vide (heure inconnue), `end` jour de fin d'une période ou vide. Heures de Paris. */
export function dateCorrection(date: string, time: string, end: string, had: { end: boolean }): Parsed {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (time && !/^\d{2}:\d{2}$/.test(time)) || (end && !/^\d{4}-\d{2}-\d{2}$/.test(end))) return { error: 'Date ou heure illisible.' }
  const start = parisWallTime(date, time || '12:00')
  const last = end && end !== date ? parisWallTime(end, '23:59') : null
  if (!start || (end && end !== date && !last)) return { error: 'Cette date n’existe pas.' }
  if (last && last <= start) return { error: 'La fin est avant le début.' }
  return {
    value: { start_date: start.toISOString(), end_date: last?.toISOString() ?? null, time_known: Boolean(time), days_known: 'unknown', sessions: null },
    // Une source muette sur la fin garde celle de la fiche : la surveiller ferait croire à un changement.
    watched: ['start_date', 'time_known', ...(had.end ? ['end_date'] : [])],
  }
}

export function priceCorrection(raw: string, from: boolean): Parsed {
  const euros = Number(raw.replace(',', '.').replace(/[\s€]/g, ''))
  if (!raw.trim() || !Number.isFinite(euros) || euros < 0 || euros > 2000) return { error: 'Écris un prix entre 0 et 2 000 €. 0 veut dire gratuit.' }
  const cents = Math.round(euros * 100)
  return {
    value: { price_min: cents, price_max: cents, is_free: cents === 0, price_status: cents === 0 ? 'free' : 'paid', price_from: cents > 0 && from, price_group: false },
    watched: ['price_min', 'price_max', 'price_status'],
  }
}

export function stateCorrection(choice: string): Parsed {
  if (choice === 'hidden') return { value: { status: 'draft' }, watched: ['status'] }
  if (choice === 'cancelled') return { value: { status: 'cancelled' }, watched: ['status'] }
  if (choice === 'sold_out' || choice === 'on_sale') return { value: { ticket_shown: choice }, watched: ['ticket_shown'] }
  return { error: 'Choisis un état.' }
}

const text = (v: unknown) => (v == null || v === '' ? 'rien' : String(v))

/** Ce que dit un groupe de colonnes, en français. `names` : lieux et catégories par identifiant. */
export function describe(field: CorrectionField, v: Row, names: Map<string, string>, day: (iso: string, timeKnown: boolean) => string, price: (cents: number) => string): string {
  switch (field) {
    case 'title':
      return `« ${text(v.title)} »`
    case 'date':
      return v.start_date ? day(String(v.start_date), v.time_known !== false) + (v.end_date ? `, jusqu’au ${day(String(v.end_date), false)}` : '') : 'rien'
    case 'venue':
      return names.get(String(v.venue_id)) ?? 'un autre lieu'
    case 'category':
      return names.get(String(v.category_id)) ?? 'une autre catégorie'
    case 'price':
      return v.price_status === 'unknown' ? 'prix inconnu' : v.price_status === 'free' ? 'gratuit' : price(Number(v.price_min ?? 0))
    case 'state':
      if (v.ticket_shown) return v.ticket_shown === 'sold_out' ? 'complet' : v.ticket_shown === 'on_sale' ? 'pas complet' : 'rien sur les places'
      return v.status === 'draft' ? 'masquée' : v.status === 'cancelled' ? 'annulée' : v.status === 'active' ? 'en ligne' : text(v.status)
    case 'address':
      return [v.address, v.zip_code].filter(Boolean).join(', ') || 'rien'
  }
}
