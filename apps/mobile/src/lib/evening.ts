/**
 * « Trois idées pour ce soir » (APP-002) : les réponses, gardées le temps que l'appli est ouverte. La liste des
 * résultats peut en changer une (« Change un seul critère ») : le questionnaire doit la retrouver changée.
 */
import { useCallback, useState, useSyncExternalStore } from 'react'
import { useFocusEffect } from 'expo-router'
import type { BackId, BudgetId, LeaveId } from '@/shared'

export interface Answers {
  leave: LeaveId
  people: number
  budget: BudgetId
  back: BackId
}

let answers: Answers = { leave: 'maintenant', people: 1, budget: 'tous', back: 'libre' }
const listeners = new Set<() => void>()

export function setAnswers(next: Partial<Answers>) {
  answers = { ...answers, ...next }
  for (const l of listeners) l()
}

export const useAnswers = (): Answers =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => answers
  )

/** L'heure, relue chaque minute tant que l'écran est devant : une heure de départ passée ne se propose plus. */
export function useMinute(): Date {
  const [now, setNow] = useState(() => new Date())
  useFocusEffect(
    useCallback(() => {
      setNow(new Date())
      const timer = setInterval(() => setNow(new Date()), 60_000)
      return () => clearInterval(timer)
    }, [])
  )
  return now
}
