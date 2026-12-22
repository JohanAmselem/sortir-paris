'use client'

import { useEffect, useState } from 'react'
import { EventRail, SectionHeader } from '@/components/events/blocks'
import { useSavedIds } from '@/components/events/saved-ids'
import type { ForYouResponse } from '@/lib/api-v2/contract'
import { readLocalTastes } from '@/lib/local-tastes'
import { hasTastes, tastesToParams } from '@/lib/tastes'

/**
 * « Pour toi » : une rangée selon les goûts (compte, sinon ceux choisis sur cet
 * appareil). Rien ne s'affiche tant qu'aucun goût n'est connu.
 */
export function ForYou() {
  const { member } = useSavedIds()
  const [found, setFound] = useState<{ events: ForYouResponse['events']; at: Date } | null>(null)

  useEffect(() => {
    if (member === null) return
    const local = readLocalTastes()
    if (!member && !hasTastes(local)) return
    const ctrl = new AbortController()
    fetch(`/api/v2/for-you${member ? '' : `?${tastesToParams(local)}`}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<ForYouResponse>) : null))
      .then((d) => d?.personalized && d.events.length >= 3 && setFound({ events: d.events, at: new Date() }))
      .catch(() => {})
    return () => ctrl.abort()
  }, [member])

  if (!found) return null
  return (
    <section aria-labelledby="pour-toi-titre" className="px-4 pt-12">
      <SectionHeader id="pour-toi-titre" title="Pour toi" href={member ? '/compte/parametres' : '/newsletter'} linkLabel="Mes goûts" />
      <EventRail events={found.events.slice(0, 8)} now={found.at} className="mt-4" />
    </section>
  )
}
