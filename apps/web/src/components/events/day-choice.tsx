'use client'

import { createContext, useContext, useMemo, useState } from 'react'
import type { SessionDay } from '@/lib/events/sessions'

interface Choice {
  picked: number
  pick: (i: number) => void
  /** Début de la séance choisie (ISO) ; null pour une sortie à date unique. */
  at: string | null
}

const Ctx = createContext<Choice>({ picked: 0, pick: () => {}, at: null })

/** Le jour choisi sur une fiche, partagé par « Quand », « Calendrier » et « Proposer à des amis ». */
export function DayChoice({ days, next, children }: { days: SessionDay[]; next: string | null; children: React.ReactNode }) {
  const [picked, pick] = useState(0)
  const at = picked === 0 ? next : (days[picked]?.starts[0] ?? next)
  const value = useMemo(() => ({ picked, pick, at }), [picked, at])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useDayChoice = () => useContext(Ctx)
