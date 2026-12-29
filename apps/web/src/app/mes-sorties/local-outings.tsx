'use client'

import { useEffect, useState } from 'react'
import { OutingTicket } from '@/components/events/ticket'
import { useSavedIds } from '@/components/events/saved-ids'
import type { CardEvent } from '@/lib/events/types'
import { mergeOutings, outingGroups, pastGroups, type OutingGroup } from '@/lib/outings'
import { effectiveEnd } from '@/lib/paris-time'

/** Les sorties gardées dans ce navigateur, sans compte (MES-001). Rien ne s'affiche tant qu'il n'y en a pas. */
export function LocalOutings({ nowIso }: { nowIso: string }) {
  const { ids, member } = useSavedIds()
  const [events, setEvents] = useState<CardEvent[] | null>(null)
  const [failed, setFailed] = useState(false)
  const key = member === false && ids ? [...ids].sort().join() : ''

  useEffect(() => {
    if (!key) return
    let cancelled = false
    fetch('/api/v2/cards', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: key.split(',') }) })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        const body = (await res.json()) as { events: CardEvent[] }
        if (!cancelled) setEvents(body.events)
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [key])

  if (!key) return null
  if (failed) return <p className="t-body mt-6 text-text-secondary" role="status">Tes sorties gardées ne se chargent pas. Réessaie dans un instant.</p>
  if (!events) return <p className="t-body mt-6 text-text-muted" role="status">On retrouve tes sorties…</p>
  const now = new Date(nowIso)
  const all = mergeOutings(events, [])
  const past = all.filter((o) => effectiveEnd(o.event) < now)
  const groups: OutingGroup[] = [...outingGroups(all.filter((o) => !past.includes(o)), now), ...(past.length ? [{ key: 'past', label: 'Passées', items: pastGroups(past, now).flatMap((g) => g.items) }] : [])]
  if (!groups.length) return null
  return (
    <>
      {groups.map((g) => (
        <section key={g.key} aria-labelledby={`l-${g.key}`} className="mt-6">
          <h2 id={`l-${g.key}`} className="t-micro text-text-muted">
            {g.label}
          </h2>
          <ul className="mt-2 space-y-2.5">
            {g.items.map((o) => (
              <li key={o.event.id}>
                <OutingTicket outing={o} now={now} past={g.key === 'past'} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="t-small mt-4 text-text-muted">Gardées sur cet appareil. Si tu vides ton navigateur, elles partent avec.</p>
    </>
  )
}
