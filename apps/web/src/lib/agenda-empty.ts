/**
 * Quand l'Agenda n'a rien : dire quoi exactement (« Pas d'humour gratuit ce soir »)
 * et proposer de changer un seul critère. Pur ; les nombres sont comptés par lib/agenda.ts.
 */
import { CATEGORY_BY_SLUG, INTENT_BY_SLUG, TOPIC_RULES } from './events/taxonomy'
import { GENRE_BY_SLUG } from './tastes'
import { displayedText } from './agenda-view'
import type { AgendaUnderstood, CritereChange } from './api-v2/contract'

/** Nom à employer dans une phrase : « pas de concert gratuit », « expos gratuites ». */
interface Noun {
  one: string
  many: string
  feminine?: boolean
  /** Reste au singulier : « humour », « théâtre ». */
  mass?: boolean
}

const NOUNS: Record<string, Noun> = {
  concerts: { one: 'concert', many: 'concerts' },
  expos: { one: 'expo', many: 'expos', feminine: true },
  theatre: { one: 'théâtre', many: 'théâtre', mass: true },
  spectacles: { one: 'spectacle', many: 'spectacles' },
  danse: { one: 'danse', many: 'danse', feminine: true, mass: true },
  cinema: { one: 'cinéma', many: 'cinéma', mass: true },
  festivals: { one: 'festival', many: 'festivals' },
  conferences: { one: 'rencontre', many: 'rencontres', feminine: true },
  ateliers: { one: 'atelier', many: 'ateliers' },
  visites: { one: 'visite', many: 'visites', feminine: true },
  soirees: { one: 'soirée', many: 'soirées', feminine: true },
  sport: { one: 'sport', many: 'sport', mass: true },
}
const ANY: Noun = { one: 'sortie', many: 'sorties', feminine: true }

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function nounOf(u: AgendaUnderstood): Noun | null {
  const topic = u.topics?.[0]
  if (topic) return { one: lower(TOPIC_RULES[topic]?.label ?? topic), many: lower(TOPIC_RULES[topic]?.label ?? topic), mass: true }
  const genre = u.genres?.[0]
  if (genre) return { one: lower(GENRE_BY_SLUG[genre]?.label ?? genre), many: lower(GENRE_BY_SLUG[genre]?.label ?? genre), mass: true }
  if (!u.impliedCategories && u.categories.length === 1) return NOUNS[u.categories[0]] ?? { one: lower(CATEGORY_BY_SLUG[u.categories[0]]?.name ?? 'sortie'), many: lower(CATEGORY_BY_SLUG[u.categories[0]]?.plural ?? 'sorties') }
  return null
}

function whenWords(u: AgendaUnderstood): string {
  if (!u.when || !u.whenLabel) return ''
  if (/^\d{4}-\d{2}$/.test(u.when)) return `en ${lower(u.whenLabel)}`
  if (/^\d{4}-\d{2}-\d{2}$/.test(u.when)) return /^(demain|ce soir|aujourd)/i.test(u.whenLabel) ? lower(u.whenLabel) : `le ${lower(u.whenLabel)}`
  return lower(u.whenLabel)
}

function placeWords(u: AgendaUnderstood, zone: string | null): string {
  if (u.station) return `près de ${u.station.name}`
  const arr = u.arrondissements ?? []
  if (arr.length) return `dans le ${arr.length > 1 ? `${arr.slice(0, -1).join(', ')} ou le ${arr.at(-1)}` : arr[0]}`
  return zone === 'paris' ? 'dans Paris' : zone === 'banlieue' ? 'en banlieue' : ''
}

const join = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(' ')

type Criterion = 'price' | 'when' | 'kind' | 'place' | 'hour' | 'text'

/** Les adresses à retirer pour lever un critère. */
const KEYS: Record<Criterion, string[]> = {
  price: ['free', 'max'],
  when: ['when'],
  kind: ['cat', 'topic', 'genre', 'mood'],
  place: ['arr', 'zone', 'pres', 'lat', 'lng', 'radius'],
  hour: ['hour'],
  text: ['q', 'raw'],
}
const COUNTED: Record<Criterion, CritereChange> = { price: 'prix', when: 'date', kind: 'genre', place: 'lieu', hour: 'heure', text: 'texte' }
const ORDER: Criterion[] = ['price', 'when', 'kind', 'place', 'hour', 'text']

function present(u: AgendaUnderstood, state: URLSearchParams): Criterion[] {
  return ORDER.filter((c) => (c === 'kind' && u.impliedCategories ? KEYS.kind.some((k) => k !== 'cat' && state.get(k)) : KEYS[c].some((k) => state.get(k))))
}

/** « Pas d'humour gratuit ce soir », « Aucune sortie pour U2 », sinon la phrase générale. */
export function emptyTitle(u: AgendaUnderstood, state: URLSearchParams, raw?: string | null): string {
  if (!present(u, state).length) return 'Rien pour ces critères'
  const noun = nounOf(u) ?? ANY
  const f = noun.feminine
  const price = u.free ? (f ? 'gratuite' : 'gratuit') : u.maxPrice != null ? `à ${u.maxPrice}\u00a0€ maximum` : ''
  const moods = (u.intents ?? []).map((i) => lower(INTENT_BY_SLUG[i]?.label ?? i)).join(', ')
  const tail = join(price, moods, u.hour?.label, placeWords(u, state.get('zone')), whenWords(u))
  const text = displayedText(raw, u.text)
  if (text) return join(noun.mass ? `Pas ${de(noun.one)}` : `${f ? 'Aucune' : 'Aucun'} ${noun.one}`, `pour ${text}`, tail)
  return join(`Pas ${de(noun.one)}`, tail)
}

const de = (word: string) => (/^[aeiouyéèêh]/i.test(word) ? `d’${word}` : `de ${word}`)

/** Au plus trois propositions, un seul critère changé à chaque fois. Rien avec un seul critère. */
export function relaxations(u: AgendaUnderstood, state: URLSearchParams, raw?: string | null): Array<{ label: string; params: URLSearchParams; change: CritereChange }> {
  const list = present(u, state)
  if (list.length < 2) return []
  const noun = nounOf(u)
  const many = noun ?? ANY
  const agree = (word: string) => word + (many.feminine ? 'e' : '') + (many.mass ? '' : 's')
  const text = displayedText(raw, u.text)
  const words = (without: Criterion): string => {
    const has = (c: Criterion) => c !== without && list.includes(c)
    const price = has('price') ? (u.free ? (has('kind') && noun ? agree('gratuit') : 'gratuit') : u.maxPrice != null ? `à ${u.maxPrice}\u00a0€ maximum` : '') : ''
    const moods = has('kind') ? (u.intents ?? []).map((i) => lower(INTENT_BY_SLUG[i]?.label ?? i)).join(', ') : ''
    return upper(join(
      has('kind') && noun ? noun.many : '',
      has('text') && text ? `«\u00a0${text}\u00a0»` : '',
      price,
      moods,
      has('hour') ? u.hour?.label : '',
      has('place') ? placeWords(u, state.get('zone')) : '',
      has('when') ? whenWords(u) : ''
    ))
  }
  const END: Record<Criterion, string> = {
    price: u.free ? `${agree('payant')} aussi` : 'à tous les prix',
    when: 'un autre jour',
    kind: 'tous genres',
    place: 'partout',
    hour: 'à toute heure',
    text: `sans «\u00a0${text}\u00a0»`,
  }
  return list.slice(0, 3).map((c) => {
    const params = new URLSearchParams(state)
    for (const k of KEYS[c]) params.delete(k)
    return { label: `${words(c)}, ${END[c]}`, params, change: COUNTED[c] }
  })
}
