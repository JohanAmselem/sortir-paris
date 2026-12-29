'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { TramFront, X } from 'lucide-react'
import type { Station } from '@/lib/evening/stations'
import { cn } from '@/lib/utils'

type Stations = typeof import('@/lib/evening/stations')

interface Props {
  value: Station | null
  onPick: (s: Station) => void
  onClear?: () => void
  autoFocus?: boolean
  className?: string
}

/** Le choix de station de Trois choix, pour la carte. Rien n'est enregistré ni envoyé. */
export function StationField({ value, onPick, onClear, autoFocus, className }: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [lib, setLib] = useState<Stations | null>(null)
  const [text, setText] = useState(value?.name ?? '')
  const [error, setError] = useState(false)

  // La liste officielle (35 Ko) n'arrive que si on s'en sert.
  useEffect(() => {
    let on = true
    import('@/lib/evening/stations').then((m) => on && setLib(m)).catch(() => {})
    if (autoFocus) input.current?.focus()
    return () => {
      on = false
    }
  }, [autoFocus])

  const pick = (raw: string, exact: boolean) => {
    const s = exact ? lib?.exactStation(raw) : lib?.findStation(raw)
    if (s) {
      setText(s.name)
      setError(false)
      onPick(s)
    } else if (!exact) setError(Boolean(raw.trim()))
  }

  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault()
        pick(text, false)
      }}
    >
      <label htmlFor={id} className="sr-only">
        Autour d’une station
      </label>
      <div className="relative">
        <TramFront className="pointer-events-none absolute left-4 top-3.5 h-5 w-5 text-text-secondary" aria-hidden />
        <input
          ref={input}
          id={id}
          list={`${id}-l`}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setError(false)
            // Un nom choisi dans la liste part tout de suite ; un nom tapé attend « Entrée ».
            if ((e.nativeEvent as InputEvent).inputType !== 'insertText' && !(e.nativeEvent as InputEvent).inputType?.startsWith('delete')) pick(e.target.value, true)
          }}
          enterKeyHint="search"
          placeholder="Autour d’une station : République"
          autoComplete="off"
          aria-describedby={error ? `${id}-e` : undefined}
          aria-invalid={error || undefined}
          className={cn('t-body h-12 w-full rounded-full border border-border-strong bg-field pl-12 text-ink placeholder:text-text-muted focus:border-accent focus:outline-none', value && onClear ? 'pr-12' : 'pr-4')}
        />
        {value && onClear && (
          <button
            type="button"
            onClick={() => {
              setText('')
              onClear()
              input.current?.focus()
            }}
            aria-label={`Ne plus chercher autour de ${value.name}`}
            className="absolute right-0.5 top-0.5 flex h-11 w-11 items-center justify-center rounded-full text-text-secondary hover:text-ink"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        )}
        <datalist id={`${id}-l`}>
          {lib?.STATIONS.map((s) => (
            <option key={s.slug} value={s.name} />
          ))}
        </datalist>
      </div>
      {error && (
        <p id={`${id}-e`} role="alert" className="t-small mt-2 px-1 text-error">
          On ne trouve pas cette station. Choisis-la dans la liste.
        </p>
      )}
    </form>
  )
}
