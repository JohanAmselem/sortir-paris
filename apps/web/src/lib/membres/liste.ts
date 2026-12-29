/** La liste des membres (page /admin/membres) : lecture seule. PUR. */
import { foldText } from '../events/fold'
import { formatShortDay, parisDate, parisISODate, parisParts } from '../paris-time'

export interface Member {
  id: string
  /** « Camille D. » */
  name: string
  email: string
  /** ISO */
  joinedAt: string
  /** Dernière fiche ouverte en étant connecté ; null : aucune. */
  seenAt: string | null
  saved: number
  follows: number
  letter: boolean
}

export type MemberFilter = 'tous' | 'semaine' | 'lettre'
export const FILTERS: Array<{ value: MemberFilter; label: string }> = [
  { value: 'tous', label: 'Tous' },
  { value: 'semaine', label: '7 derniers jours' },
  { value: 'lettre', label: 'Reçoivent la lettre' },
]

/** Le prénom et l'initiale du nom ; sans nom, le début de l'adresse. */
export function shortName(name: string | null | undefined, email: string): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (!words.length) return email.split('@')[0]
  const last = words.length > 1 ? [...words.at(-1)!][0] : null
  return last && /\p{L}/u.test(last) ? `${words[0]} ${last.toUpperCase()}.` : words[0]
}

export const joinedThisWeek = (m: Member, now: Date) => now.getTime() - new Date(m.joinedAt).getTime() < 7 * 86400_000

/** La recherche ne quitte pas la page : aucune adresse dans une URL ni dans un journal. */
export function filterMembers(list: Member[], query: string, filter: MemberFilter, now: Date): Member[] {
  const q = foldText(query).trim()
  return list.filter(
    (m) =>
      (filter !== 'semaine' || joinedThisWeek(m, now)) &&
      (filter !== 'lettre' || m.letter) &&
      (!q || foldText(m.name).includes(q) || m.email.toLowerCase().includes(q))
  )
}

/** « aujourd’hui », « hier », « 28 déc. ». */
export function dayText(iso: string, now: Date): string {
  const d = new Date(iso)
  const p = parisParts(now)
  if (parisISODate(d) === parisISODate(now)) return 'aujourd’hui'
  if (parisISODate(d) === parisISODate(parisDate(p.year, p.month, p.day - 1, 12))) return 'hier'
  return formatShortDay(d, now)
}
