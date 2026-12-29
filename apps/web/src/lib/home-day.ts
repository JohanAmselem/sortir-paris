import { homeDay } from './home-freshness'

/** Le jour écrit dans la page d'accueil, pour vérifier qu'une copie gardée en mémoire n'est pas celle de la veille (ACC-007). */
export const DAY_ATTRIBUTE = 'data-jour'

export const homeDayIn = (html: string): string | null => new RegExp(`${DAY_ATTRIBUTE}="([^"]+)"`).exec(html)?.[1] ?? null

/** Compare la page servie à la date de Paris, et la fait refaire si elle date. Une seule reprise, puis on le dit. */
export async function checkHomeDay(read: () => Promise<string>, rebuild: () => Promise<void>, now: () => Date = () => new Date()): Promise<{ ok: boolean; shown: string | null; expected: string; rebuilt: boolean }> {
  const shown = homeDayIn(await read())
  if (shown === homeDay(now())) return { ok: true, shown, expected: homeDay(now()), rebuilt: false }
  await rebuild()
  const again = homeDayIn(await read())
  return { ok: again === homeDay(now()), shown, expected: homeDay(now()), rebuilt: true }
}
