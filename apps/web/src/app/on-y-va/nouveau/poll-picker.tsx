'use client'

import { useState } from 'react'
import { ProposeButton } from '@/components/events/propose-button'
import { Check } from 'lucide-react'
import { spacedHours } from '@/lib/agenda-view'
import { proposeItem } from '@/lib/propose'
import { formatWhen } from '@/lib/paris-time'
import type { CardEvent } from '@/lib/events/types'
import { cn } from '@/lib/utils'

export function PollPicker({ events, nowIso }: { events: CardEvent[]; nowIso: string }) {
  const [picked, setPicked] = useState<string[]>([])
  const now = new Date(nowIso)
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 3 ? [...p, id] : p))
  return (
    <>
      <ul className="mt-6 divide-y divide-border rounded-2xl border border-border bg-surface px-4">
        {events.map((e) => {
          const on = picked.includes(e.id)
          const full = !on && picked.length >= 3
          return (
            <li key={e.id}>
              <label className={cn('flex min-h-14 cursor-pointer items-center gap-3 py-3', full && 'cursor-default opacity-50')}>
                <input type="checkbox" checked={on} disabled={full} onChange={() => toggle(e.id)} className="peer sr-only" />
                <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent', on ? 'border-accent bg-accent text-paper' : 'border-border-strong')} aria-hidden>
                  {on && <Check className="h-4 w-4" strokeWidth={3} />}
                </span>
                <span className="min-w-0">
                  <span className="t-body line-clamp-2 block font-semibold text-ink">{e.title}</span>
                  <span className="t-small block truncate text-text-muted">{[spacedHours(formatWhen(e, now)), e.venue?.name].filter(Boolean).join(' · ')}</span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>
      <div className="sticky bottom-20 mt-5 md:bottom-4">
        <ProposeButton key={picked.join()} items={events.filter((e) => picked.includes(e.id)).map((e) => proposeItem(e, now))} disabled={picked.length < 2} tone="accent" />
      </div>
    </>
  )
}
