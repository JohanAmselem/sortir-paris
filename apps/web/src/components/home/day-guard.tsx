'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { homeDay } from '@/lib/home-freshness'

const TRIES = 6
const EVERY_MS = 30_000

/**
 * Une copie de la veille, ou un onglet resté ouvert après minuit : on relit l'accueil (ACC-007).
 * Six essais au plus, étalés sur trois minutes : la tâche de 0 h passe dans la première.
 */
export function DayGuard({ day }: { day: string }) {
  const router = useRouter()
  useEffect(() => {
    let left = TRIES
    const check = () => {
      if (document.visibilityState !== 'visible' || homeDay(new Date()) === day || left-- <= 0) return
      router.refresh()
    }
    check()
    const every = setInterval(check, EVERY_MS)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    return () => {
      clearInterval(every)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
    }
  }, [day, router])
  return null
}
