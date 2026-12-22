'use client'

import { useState } from 'react'
import { Loader2, MapPin } from 'lucide-react'
import { EventCard } from '@/components/events/event-card'
import type { SoonResponse } from '@/lib/api-v2/contract'
import type { CardEvent } from '@/lib/events/types'
import { useNearMe } from '@/lib/use-near-me'

/** « Ça commence bientôt près de moi » : dans les 2 heures, le plus proche d'abord. */
export function SoonNearMe({ className }: { className?: string }) {
  const { near, locate, setNear } = useNearMe()
  const [found, setFound] = useState<{ events: CardEvent[]; at: Date } | null>(null)
  const [loading, setLoading] = useState(false)
  const busy = loading || near.status === 'loading'

  const search = async () => {
    const pos = await locate()
    if (!pos) return
    setLoading(true)
    try {
      const res = await fetch(`/api/v2/soon?lat=${pos.lat}&lng=${pos.lng}`)
      const body = (await res.json().catch(() => ({}))) as SoonResponse & { error?: string }
      if (!res.ok) throw new Error(body.error ?? 'La recherche a échoué. Réessaie dans un instant.')
      setFound({ events: body.events, at: new Date() })
    } catch (err) {
      setNear({ status: 'error', message: err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message })
    } finally {
      setLoading(false)
    }
  }

  return (
    <section aria-label="Bientôt, près de moi" className={className}>
      <button
        type="button"
        onClick={search}
        disabled={busy}
        className="t-small inline-flex min-h-11 items-center gap-2 rounded-full bg-accent-soft px-4 font-semibold text-accent transition-colors hover:bg-accent/25 disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <MapPin className="h-4 w-4" aria-hidden />}
        Près de moi, dans les 2 heures
      </button>
      <div aria-live="polite">
        {near.status === 'error' && <p className="t-small mt-2 text-text-secondary">{near.message}</p>}
        {found && !busy && found.events.length === 0 && <p className="t-small mt-2 text-text-secondary">Rien ne commence près de toi dans les 2 heures.</p>}
        {found && found.events.length > 0 && (
          <ul className="mt-2 divide-y divide-border rounded-2xl border border-border bg-surface px-4">
            {found.events.map((e) => (
              <li key={e.id}>
                <EventCard event={e} variant="row" now={found.at} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
