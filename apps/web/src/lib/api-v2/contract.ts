/**
 * Contrat de l'API de l'appli 2.0 et du site refondu (`/api/v2/*`).
 *
 * Fichier PUR : seulement des types (l'appli Expo l'importe tel quel). Les routes
 * vérifient leurs réponses avec `satisfies`.
 *
 * Les routes `/api/v1/*` restent inchangées : l'appli 1.0 des stores les appelle.
 */
import type { CardEvent } from '../events/types'
import type { BackId, BudgetId, LeaveId } from '../evening/evening'
import type { Frequency } from '../letter/frequency'
import type { Tastes } from '../tastes'

/** `night` : de minuit à 4 h, ce qui est encore ouvert ; `evening` : le soir qui vient. */
export type HomeWhen = 'tonight' | 'tomorrow' | 'weekend' | 'night' | 'evening'

export interface EnvieTile {
  slug: 'concerts' | 'scene' | 'expos' | 'soirees' | 'famille' | 'gratuit'
  label: string
  /** Paramètres de l'Agenda (même schéma que les URL du site). */
  params: string
  imageUrl: string | null
}

export interface HomeV2Response {
  generatedAt: string
  when: HomeWhen
  /** « Ce soir », « Demain », « Ce week-end » */
  whenLabel: string
  /** Nombre de sorties de la période, le même que dans l'Agenda : cinéma à part, expos et saisons en plus. */
  count: number
  /** Expos et saisons en cours pendant la période, en plus de `count`. */
  ongoing?: number
  /** Notre choix : 3 à 5 sorties fortes, chacune avec sa raison (`reason`). */
  picks: CardEvent[]
  /** « Notre choix », ou « Ce soir et demain » quand la soirée est trop avancée. */
  picksTitle?: string
  envies: EnvieTile[]
  weekend: CardEvent[]
  /** Les grosses dates : grandes salles, des semaines aux mois à venir, triées par date. */
  bigDates: CardEvent[]
  expos: CardEvent[]
}

export interface MonthCountV2 {
  /** YYYY-MM */
  key: string
  /** « Mars », « Janv. 27 » */
  label: string
  n: number
}

export interface DayCountV2 {
  /** YYYY-MM-DD */
  key: string
  n: number
}

export interface AgendaUnderstood {
  /** Valeur `when` comprise (choisie ou lue dans la recherche), null = tout le futur. */
  when: string | null
  whenLabel: string | null
  /** Texte réellement cherché après lecture des dates et des filtres. */
  text: string | null
  categories: string[]
  free: boolean
  /** Catégories déduites d'un style (« jazz ») : ne pas les montrer en étiquettes. */
  impliedCategories?: boolean
  /** Styles choisis (paramètre `genre`). */
  genres?: string[]
  /** Critères lus dans le texte ou choisis (30/12/2026) ; absents quand il n'y en a pas. */
  topics?: string[]
  intents?: string[]
  arrondissements?: string[]
  maxPrice?: number
  /** Heure de début : valeur du paramètre `hour` et libellé (« après 22 h »). */
  hour?: { param: string; label: string }
  /** Station nommée : valeur du paramètre `pres` et libellé (« à moins de 1,5 km de Bastille »). */
  station?: { slug: string; name: string; label: string }
  /** Une heure sans jour : on lit les 7 prochains jours. */
  weekByDefault?: boolean
  /** Ce qu'on n'a pas su prendre en compte, à dire à l'écran. */
  ignored?: Array<{ text: string; hint: string }>
  /** Mot corrigé (« consert » → « concert »). `q` : la recherche à envoyer pour la suite de la liste. */
  corrected?: { from: string; to: string; q: string }
}

/** Sans résultat : ce que donnerait la même recherche avec un critère de moins. */
/** Le type de critère qu'une proposition change. */
export type CritereChange = 'prix' | 'date' | 'genre' | 'lieu' | 'heure' | 'texte'

export interface AgendaAlternative {
  label: string
  /** Paramètres de l'Agenda. */
  params: string
  n: number
  /** Le critère levé ; sert seulement à compter les propositions suivies (MSR-001). */
  change?: CritereChange
}

export interface AgendaArtist {
  key: string
  name: string
  dates: number
}

export interface AgendaVenue {
  name: string
  slug: string
  area: string | null
}

export interface AgendaResponse {
  understood: AgendaUnderstood
  events: CardEvent[]
  /** À repasser en `cursor` pour la suite ; null à la fin. */
  nextCursor: string | null
  /** Pagination par décalage (tri par distance) : décalage suivant, ou null. */
  nextOffset: number | null
  /** Présents sur la première page seulement : */
  total?: number
  /** Expos et spectacles déjà à l'affiche pendant la période (10 premiers, montrés à part). */
  ongoing?: CardEvent[]
  /** Leur nombre total (« Tout voir » : mêmes paramètres + `affiche=1`). */
  ongoingTotal?: number
  /** Les 18 prochains mois avec leur nombre de sorties (mêmes filtres). */
  months?: MonthCountV2[]
  /** Les jours du mois choisi (quand `when` est un mois). */
  days?: DayCountV2[]
  /** Quand il y a un texte : artistes et lieux qui correspondent. */
  artists?: AgendaArtist[]
  venues?: AgendaVenue[]
  /** Quand il n'y a rien du tout : ce qui manque, un critère à changer, un nom proche. */
  empty?: { title: string; alternatives: AgendaAlternative[]; closest: string | null }
}

// ── Goûts, lettre, « Pour toi » (22/12/2026) ─────────────────────────────────

/** 'none' jamais inscrit · 'pending' à confirmer par e-mail · 'off' désinscrit. */
export type LetterStatus = 'none' | 'pending' | 'active' | 'paused' | 'off'

/**
 * GET /api/v2/letter (membre) ; PUT /api/v2/letter {tastes?, subscribe?, frequency?} (membre).
 * PUT enregistre les goûts (lettre ET « Pour toi ») et le rythme de la lettre. `subscribe: true` vaut accord
 * explicite, `false` désinscrit, absent = la lettre ne change pas.
 */
export interface LetterResponse {
  status: LetterStatus
  email: string | null
  tastes: Tastes
  /** « weekly » tant que rien n'est choisi. */
  frequency: Frequency
  /** Jour de la prochaine lettre (« 2027-01-07 ») ; null si elle ne part pas. */
  nextLetter: string | null
  /** ISO, quand status = 'paused'. */
  pausedUntil: string | null
}

/**
 * GET /api/v2/for-you?cat&genre&fam&arr&max&free (lib/tastes.ts → tastesToParams).
 * Connecté sans paramètre : goûts du compte. `personalized: false` = aucun goût connu, listes vides.
 */
export interface ForYouResponse {
  personalized: boolean
  /** Cette semaine, chacune avec sa raison (`reason`). */
  events: CardEvent[]
}

/** GET /api/v2/soon?lat&lng : commence dans les 2 heures, le plus proche d'abord. */
export interface SoonResponse {
  events: CardEvent[]
}

/** GET /api/v2/deadlines : ce qui ferme bientôt, et les grandes dates dont la billetterie ouvre. */
export interface DeadlinesResponse {
  /** Expos et spectacles qui finissent dans les 14 jours. */
  ending: CardEvent[]
  /** Billetterie qui ouvre dans les 14 jours, ou ouverte depuis moins de 7 jours. */
  toBook: Array<{ event: CardEvent; onSaleAt: string }>
}

export type InviteAnswer = 'yes' | 'maybe' | 'no'

export interface InviteReply {
  name: string
  answer: InviteAnswer
}

/** POST /api/v2/invites {eventId, name?} (membre) : le même lien si on redemande. */
export interface InviteResponse {
  token: string
  /** Adresse à partager : https://www.panameclub.fr/on-y-va/… */
  url: string
  /** Message prêt à envoyer (contient déjà l'adresse). */
  message: string
  hostName: string
  replies: InviteReply[]
}

/** GET /api/v2/invites (membre) : ses invitations à venir, avec les réponses. */
export interface InvitesResponse {
  invites: Array<InviteResponse & { event: CardEvent }>
}

/**
 * GET /api/v2/calendar (membre) : adresse de son agenda (créée au premier appel).
 * DELETE : l'ancienne adresse cesse de marcher, une nouvelle est créée.
 */
export interface CalendarResponse {
  /** webcal://… : s'ouvre dans l'app Calendrier d'Apple. */
  webcalUrl: string
  /** Lien d'ajout à Google Agenda. */
  googleUrl: string
}

export interface EveningChoice {
  event: CardEvent
  /** Trajet estimé depuis la station, en minutes (multiple de 5). */
  travelMin: number
  /** ISO ; null : pas d'heure de fin (soirée). */
  endsAt: string | null
  /** La source donne l'heure de fin. */
  endKnown: boolean
}

/** Un seul critère changé, et le nombre de sorties qu'on verra alors (`null` : pas compté). */
export interface EveningUnlock {
  label: string
  count: number | null
  budget: BudgetId
  back: BackId
  leave: LeaveId
  when: 'tonight' | 'tomorrow'
}

/** GET /api/v2/evening?from=<station>&budget=gratuit|20|25|40|tous&back=2100|2230|2330|0030|libre[&leave=1900][&when=tomorrow] */
export interface EveningResponse {
  when: 'tonight' | 'tomorrow'
  from: { slug: string; name: string }
  /** Classées ; l'écran en montre trois, de genres différents. Trajets estimés. */
  choices: EveningChoice[]
  /** Moins de trois sorties : ce qui en donnerait davantage. */
  unlock: EveningUnlock[]
}

/** Réponses d'un invité, par sortie (id). */
export interface PollReply {
  name: string
  answers: Record<string, InviteAnswer>
}

/** POST /api/v2/polls {eventIds, name?} (membre) : 2 ou 3 sorties dans un lien ; le même lien si on redemande. */
export interface PollResponse {
  token: string
  url: string
  message: string
  hostName: string
  events: CardEvent[]
  replies: PollReply[]
}

/** GET /api/v2/searches (membre) : ses recherches suivies. POST {params} en ajoute une. */
export interface SavedSearch {
  id: string
  label: string
  /** Paramètres de l'Agenda (« q=jazz&max=20 »). */
  params: string
}

/** POST /api/v2/outings/feedback {eventId, answer} (membre) : « Tu y es allé ? » */
export type OutingAnswer = 'loved' | 'went' | 'missed'
