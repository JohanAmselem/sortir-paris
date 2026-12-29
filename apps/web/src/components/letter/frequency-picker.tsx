'use client'

import { useId } from 'react'
import { FREQUENCIES, type Frequency } from '@/lib/letter/frequency'
import { cn } from '@/lib/utils'

/** Trois cartes, un seul choix : de vrais boutons radio, que le clavier et VoiceOver connaissent. */
export function FrequencyPicker({ value, onChange, legend, disabled }: { value: Frequency; onChange: (f: Frequency) => void; legend: string; disabled?: boolean }) {
  const name = useId()
  return (
    <fieldset disabled={disabled} className="space-y-3">
      <legend className="sr-only">{legend}</legend>
      {FREQUENCIES.map((f) => {
        const on = f.value === value
        return (
          <label
            key={f.value}
            className={cn(
              'flex cursor-pointer items-center gap-4 rounded-2xl border p-4 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent',
              on ? 'border-accent bg-accent-soft' : 'border-border-strong hover:border-ink'
            )}
          >
            <input type="radio" name={name} value={f.value} checked={on} onChange={() => onChange(f.value)} className="sr-only" />
            <span aria-hidden className={cn('grid h-5.5 w-5.5 shrink-0 place-items-center rounded-full border-2', on ? 'border-accent' : 'border-text-muted')}>
              {on && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}
            </span>
            <span>
              <span className="t-body block font-bold text-ink">{f.label}</span>
              <span className="t-small block text-text-secondary">{f.detail}</span>
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}
