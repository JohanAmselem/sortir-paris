/** Le rythme de la lettre. Fichier PUR (l'appli l'importe tel quel). */
export type Frequency = 'weekly' | 'biweekly' | 'monthly'

export interface FrequencyMeta {
  value: Frequency
  /** Au questionnaire. */
  label: string
  detail: string
  /** « Ta lettre : Une fois par mois, le premier jeudi ». */
  line: string
  /** Au milieu d'une phrase : « Tu reçois la lettre une fois par mois ». */
  every: string
  /** Dans la lettre. */
  title: string
  section: string
  period: string
}

export const FREQUENCIES: FrequencyMeta[] = [
  {
    value: 'weekly', label: 'Chaque semaine', detail: 'Le jeudi, tes sorties des 7 jours à venir.', line: 'Chaque semaine, le jeudi', every: 'chaque semaine',
    title: 'Tes sorties de la semaine', section: 'Ta semaine', period: 'cette semaine',
  },
  {
    value: 'biweekly', label: 'Toutes les deux semaines', detail: 'Un jeudi sur deux, les 14 jours à venir.', line: 'Toutes les deux semaines, le jeudi', every: 'toutes les deux semaines',
    title: 'Tes sorties des deux semaines', section: 'Tes deux semaines', period: 'ces deux semaines',
  },
  {
    value: 'monthly', label: 'Une fois par mois', detail: 'Le premier jeudi, tout le mois.', line: 'Une fois par mois, le premier jeudi', every: 'une fois par mois',
    title: 'Tes sorties du mois', section: 'Ton mois', period: 'ce mois-ci',
  },
]

export const cleanFrequency = (v: unknown): Frequency => (v === 'biweekly' || v === 'monthly' ? v : 'weekly')
export const frequencyMeta = (f: Frequency): FrequencyMeta => FREQUENCIES.find((x) => x.value === f)!
