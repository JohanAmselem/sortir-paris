/**
 * Les goûts : une seule définition pour la lettre, « Pour toi » et l'appli.
 * Fichier PUR (l'appli l'importe tel quel).
 */
import { ARRONDISSEMENTS, CATEGORY_BY_SLUG } from './events/taxonomy'

export type Budget = 'any' | '20' | 'free'

export interface Tastes {
  /** Slugs de catégories (taxonomy.ts). Vide = de tout. */
  categories: string[]
  /** Styles de musique (GENRES) : ne restreignent que les sorties musicales. */
  genres: string[]
  /** Aussi des sorties à faire en famille. */
  family: boolean
  /** Arrondissements : '1er', '2e' … Vide = tout Paris. */
  zones: string[]
  budget: Budget
}

export const EMPTY_TASTES: Tastes = { categories: [], genres: [], family: false, zones: [], budget: 'any' }

export interface GenreMeta {
  slug: string
  label: string
  /** « Parce que tu aimes … » */
  liked: string
  /** Expression régulière (POSIX et JS), texte en minuscules sans accents. */
  pattern: string
}

/** Mots entiers seulement : « rap » ne doit pas trouver « thérapie ». */
const words = (list: string) => `(^|[^a-z0-9])(${list})($|[^a-z0-9])`

export const GENRES: GenreMeta[] = [
  { slug: 'jazz', label: 'Jazz & blues', liked: 'le jazz', pattern: words('jazz|blues|swing|manouche|bebop') },
  { slug: 'rap', label: 'Rap & R&B', liked: 'le rap', pattern: words('rap|rappeurs?|rappeuses?|hip ?-?hop|r ?& ?b|rnb|trap|drill') },
  { slug: 'electro', label: 'Électro', liked: 'l’électro', pattern: words('electro|techno|house|dj ?-?sets?|trance|drum and bass|dubstep|disco') },
  { slug: 'rock', label: 'Rock & metal', liked: 'le rock', pattern: words('rock|metal|metalcore|punk|hardcore|grunge|indie|shoegaze') },
  { slug: 'chanson', label: 'Pop & chanson', liked: 'la chanson', pattern: words('pop|chansons?|variete|folk') },
  { slug: 'classique', label: 'Classique & opéra', liked: 'le classique', pattern: words('classique|opera|lyrique|symphoni[a-z]*|philharmoni[a-z]*|orchestre|quatuor|recital|baroque|piano|requiem') },
  { slug: 'monde', label: 'Musiques du monde', liked: 'les musiques du monde', pattern: words('reggae|salsa|samba|flamenco|fado|afro ?-?beats?|world|gnawa|rai|cumbia|bossa nova') },
]

export const GENRE_BY_SLUG = Object.fromEntries(GENRES.map((g) => [g.slug, g])) as Record<string, GenreMeta>

/** Catégories où le style de musique a un sens. */
export const MUSIC_CATEGORIES = ['concerts', 'festivals', 'soirees']

export const BUDGETS: Array<{ value: Budget; label: string }> = [
  { value: 'any', label: 'Peu importe' },
  { value: '20', label: 'Moins de 20 €' },
  { value: 'free', label: 'Gratuit' },
]

const uniq = (list: unknown, ok: (s: string) => boolean, max: number): string[] =>
  Array.isArray(list) ? [...new Set(list.filter((s): s is string => typeof s === 'string' && ok(s)))].slice(0, max) : []

/** Goûts lus d'une source quelconque (base, formulaire, téléphone) : jamais de valeur inconnue. */
export function cleanTastes(raw: Partial<Record<keyof Tastes, unknown>> | null | undefined): Tastes {
  const budget = raw?.budget
  return {
    categories: uniq(raw?.categories, (s) => s in CATEGORY_BY_SLUG, 12),
    genres: uniq(raw?.genres, (s) => s in GENRE_BY_SLUG, GENRES.length),
    family: raw?.family === true,
    zones: uniq(raw?.zones, (s) => ARRONDISSEMENTS.includes(s), 20),
    budget: budget === '20' || budget === 'free' ? budget : 'any',
  }
}

export const toggle = (list: string[], v: string): string[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

/** Cocher ou décocher une catégorie. Plus aucune musique choisie : les styles n'ont plus de sens. */
export function toggleCategory(t: Tastes, slug: string): Tastes {
  const categories = toggle(t.categories, slug)
  return { ...t, categories, genres: categories.some((x) => MUSIC_CATEGORIES.includes(x)) ? t.genres : [] }
}

export function hasTastes(t: Tastes): boolean {
  return t.categories.length > 0 || t.genres.length > 0 || t.family || t.zones.length > 0 || t.budget !== 'any'
}

/** Paramètres d'URL (`/api/v2/for-you`, Agenda) : cat, genre, fam, arr, max, free. */
export function tastesToParams(t: Tastes): URLSearchParams {
  const p = new URLSearchParams()
  if (t.categories.length) p.set('cat', t.categories.join(','))
  if (t.genres.length) p.set('genre', t.genres.join(','))
  if (t.family) p.set('fam', '1')
  if (t.zones.length) p.set('arr', t.zones.join(','))
  if (t.budget === 'free') p.set('free', '1')
  if (t.budget === '20') p.set('max', '20')
  return p
}

export function tastesFromParams(p: URLSearchParams): Tastes {
  const csv = (k: string) => (p.get(k) ?? '').split(',').filter(Boolean)
  return cleanTastes({
    categories: csv('cat'),
    genres: csv('genre'),
    family: p.get('fam') === '1',
    zones: csv('arr'),
    budget: p.get('free') === '1' ? 'free' : p.get('max') === '20' ? '20' : 'any',
  })
}

/** « Concerts, Expositions · Jazz & blues · 11e » : résumé d'une ligne. */
export function tastesSummary(t: Tastes): string {
  const bits = [
    t.categories.map((c) => CATEGORY_BY_SLUG[c]?.plural ?? c).join(', '),
    t.genres.map((g) => GENRE_BY_SLUG[g]?.label ?? g).join(', '),
    t.family ? 'En famille' : '',
    t.zones.join(', '),
    t.budget === 'any' ? '' : BUDGETS.find((b) => b.value === t.budget)!.label,
  ].filter(Boolean)
  return bits.length ? bits.join(' · ') : 'De tout, partout dans Paris'
}
