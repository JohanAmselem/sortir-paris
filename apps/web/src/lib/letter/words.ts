/** Les phrases sur le prochain envoi, écrites une fois. PUR. */
import { formatLongDay } from '../paris-time'
import { frequencyMeta, type Frequency } from './frequency'

/** « 2027-01-07 » → « jeudi 7 janvier » */
export const issueDay = (issue: string, now = new Date()) => formatLongDay(new Date(`${issue}T11:00:00Z`), now)

/** « Ta première lettre arrive jeudi 7 janvier. » Lettre éteinte : aucune date promise. */
export const arrives = (which: 'première' | 'prochaine', issue: string | null) =>
  issue ? `Ta ${which} lettre arrive ${issueDay(issue)}.` : 'On t’écrit dès que la lettre part.'

/** « Tu la reçois une fois par mois. Prochaine : jeudi 7 janvier. » */
export const rhythmLine = (f: Frequency, issue: string | null) => `Tu la reçois ${frequencyMeta(f).every}.${issue ? ` Prochaine : ${issueDay(issue)}.` : ''}`
