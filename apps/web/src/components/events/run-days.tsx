'use client'

import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { Fact } from './fact'
import { googleCalendarUrl, type CalendarEntry } from '@/lib/google-calendar'
import type { RunView } from '@/lib/events/sessions'
import { cn } from '@/lib/utils'

/** « Quand » d'une sortie à plusieurs dates : la prochaine, puis « Choisis ton jour » (FIC-002). */
export function RunDays({ run, minutes, calendar }: { run: RunView; minutes: number; calendar: CalendarEntry }) {
  const [picked, setPicked] = useState(0)
  const day = run.days[picked]
  const primary = picked === 0 || !day ? run.primary : `${day.long.charAt(0).toUpperCase()}${day.long.slice(1)}, ${day.hours}`
  const at = picked === 0 ? run.next : (day?.starts[0] ?? run.next)
  return (
    <>
      <Fact icon={<CalendarDays className="h-5 w-5" aria-hidden />} term="Quand" primary={primary} secondary={run.secondary} live>
        {at && (
          <a href={googleCalendarUrl(calendar, new Date(at), new Date(new Date(at).getTime() + minutes * 60_000))} target="_blank" rel="noopener noreferrer" className="t-small inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
            Calendrier
          </a>
        )}
      </Fact>
      {run.days.length > 1 && (
        <div className="border-b border-border py-3">
          <h2 id="jours-titre" className="t-small font-semibold text-ink">Choisis ton jour</h2>
          <div role="group" aria-labelledby="jours-titre" className="scrollbar-hide -mr-4 mt-2 flex gap-2 overflow-x-auto pr-4 md:mr-0 md:pr-0">
            {run.days.map((d, i) => (
              <button
                key={d.key}
                type="button"
                aria-pressed={i === picked}
                aria-label={`${d.long}, ${d.hours}`}
                onClick={() => setPicked(i)}
                className={cn(
                  't-small min-w-14 shrink-0 rounded-2xl border px-3 py-2 text-center transition-colors',
                  i === picked ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink'
                )}
              >
                <span className="block font-medium">{d.weekday}</span>
                <span className="block font-bold">{d.day}{d.month ? ` ${d.month}` : ''}</span>
              </button>
            ))}
          </div>
          {run.closed && <p className="t-small mt-2 text-text-muted">{run.closed}</p>}
        </div>
      )}
    </>
  )
}
