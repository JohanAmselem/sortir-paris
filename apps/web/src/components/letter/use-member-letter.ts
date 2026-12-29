'use client'

import { useEffect, useState } from 'react'
import { useSavedIds } from '@/components/events/saved-ids'
import type { LetterResponse } from '@/lib/api-v2/contract'

/** La lettre du membre connecté ; `undefined` tant qu'on ne sait pas, `null` pour un visiteur ou si la lecture rate. */
export function useMemberLetter(): LetterResponse | null | undefined {
  const { member } = useSavedIds()
  const [letter, setLetter] = useState<LetterResponse | null>()
  useEffect(() => {
    if (member === null) return
    if (!member) return setLetter(null)
    const ctrl = new AbortController()
    fetch('/api/v2/letter', { signal: ctrl.signal, cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<LetterResponse>) : null))
      .then(setLetter)
      .catch(() => {
        if (!ctrl.signal.aborted) setLetter(null)
      })
    return () => ctrl.abort()
  }, [member])
  return letter
}
