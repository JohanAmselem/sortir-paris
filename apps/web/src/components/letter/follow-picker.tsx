'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Loader2, MapPin, Music, Plus, Search, X } from 'lucide-react'
import { artistDisplayName, artistKey, isValidArtistKey } from '@/lib/artists'
import { foldText } from '@/lib/events/fold'
import { followId, type LetterFollow } from '@/lib/letter/followed'
import { isNamed } from '@/lib/search-suggestions'
import { Tile } from './tastes-picker'

interface Props {
  value: LetterFollow[]
  onAdd: (f: LetterFollow) => void
  onRemove: (f: LetterFollow) => void
  /** Quelques lieux à cocher sans rien taper. */
  known: LetterFollow[]
  error?: string | null
}

interface Found extends LetterFollow {
  detail: string
}

const ICON = { venue: MapPin, artist: Music }

/** Chercher un lieu ou un artiste, voir ce qu'on suit, retirer d'un geste. Un artiste sans date se suit aussi. */
export function FollowPicker({ value, onAdd, onRemove, known, error }: Props) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found[]>([])
  const [loading, setLoading] = useState(false)
  const [said, setSaid] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const followed = new Set(value.map(followId))

  const typed = query.trim()
  useEffect(() => {
    if (typed.length < 2) {
      setFound([])
      setLoading(false)
      return
    }
    const ctrl = new AbortController()
    const t = setTimeout(async () => {
      setLoading(true)
      const read = <T,>(url: string, none: T) =>
        fetch(`${url}?q=${encodeURIComponent(typed)}`, { signal: ctrl.signal })
          .then((r) => (r.ok ? (r.json() as Promise<T>) : none))
          .catch(() => none)
      const [a, s] = await Promise.all([
        read<{ artists: Array<{ key: string; name: string; dates: number }> }>('/api/artists/suggest', { artists: [] }),
        read<{ venues: Array<{ id: string; name: string; area: string | null }> }>('/api/suggest', { venues: [] }),
      ])
      if (ctrl.signal.aborted) return
      const q = foldText(typed).trim()
      const venues = s.venues.slice(0, 3).map((v): Found => ({ kind: 'venue', id: v.id, label: v.name, detail: v.area ? `Lieu · ${v.area}` : 'Lieu' }))
      const artists = a.artists.slice(0, 4).map((x): Found => ({ kind: 'artist', id: x.key, label: x.name, detail: `Artiste · ${x.dates} date${x.dates > 1 ? 's' : ''} à venir` }))
      // Ce qui commence par ce qu'on tape d'abord : « la cig » veut La Cigale.
      const all = [...artists, ...venues]
      setFound([...all.filter((f) => isNamed(f.label, q)), ...all.filter((f) => !isNamed(f.label, q))])
      setLoading(false)
    }, 220)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [typed])

  // Un nom déjà proposé, artiste ou lieu, ne se propose pas deux fois : « new morning » est le lieu.
  const key = artistKey(typed)
  const free: Found | null =
    typed.length >= 2 && !loading && isValidArtistKey(key) && !found.some((f) => artistKey(f.label) === key)
      ? { kind: 'artist', id: key, label: artistDisplayName(typed), detail: 'Artiste · pas de date annoncée pour l’instant' }
      : null
  const rows = [...found, ...(free ? [free] : [])]

  const choose = ({ detail: _detail, ...f }: Found) => {
    if (!followed.has(followId(f))) onAdd(f)
    setSaid(`Tu suis ${f.label}`)
    setQuery('')
  }
  const drop = (f: LetterFollow) => {
    onRemove(f)
    setSaid(`Tu ne suis plus ${f.label}`)
    // Le bouton touché disparaît : sans ça, le clavier repart du haut de la page.
    box.current?.focus({ preventScroll: true })
  }

  return (
    <div ref={box} tabIndex={-1} className="outline-none">
      <form
        role="search"
        aria-label="Chercher un lieu ou un artiste"
        onSubmit={(e) => {
          e.preventDefault()
          const q = foldText(typed).trim()
          const best = rows.find((f) => foldText(f.label).trim() === q) ?? (rows.length === 1 ? rows[0] : null)
          if (best) choose(best)
        }}
      >
        <label htmlFor={`${id}-q`} className="sr-only">
          Un lieu ou un artiste
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden />
          <input
            id={`${id}-q`}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={120}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Un lieu ou un artiste"
            aria-controls={rows.length ? `${id}-liste` : undefined}
            className="t-body h-12 w-full rounded-full border border-border-strong bg-surface pl-11 pr-11 text-ink placeholder:text-text-muted focus:border-accent focus:outline-none"
          />
          {loading && <Loader2 className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-text-muted" aria-hidden />}
        </div>
      </form>

      {rows.length > 0 && (
        <ul id={`${id}-liste`} className="mt-2 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
          {rows.map((f) => {
            const Icon = f === free ? Plus : ICON[f.kind]
            const on = followed.has(followId(f))
            return (
              <li key={followId(f)}>
                <button type="button" onClick={() => choose(f)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-surface-hover">
                  <Icon className="h-5 w-5 shrink-0 text-accent" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="t-body block truncate font-semibold text-ink">{f.label}</span>
                    <span className="t-small block text-text-secondary">{f.detail}</span>
                  </span>
                  <span className="t-small shrink-0 font-semibold text-accent">{on ? 'Suivi' : 'Suivre'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <p role="status" className="sr-only">
        {said}
      </p>
      {error && (
        <p role="alert" className="t-small mt-3 font-medium text-error">
          {error}
        </p>
      )}

      {value.length > 0 && (
        <>
          <p id={`${id}-suivis`} className="t-small mt-6 font-semibold text-text-secondary">
            Tu suis
          </p>
          <ul aria-labelledby={`${id}-suivis`} className="mt-2 flex flex-wrap gap-2">
            {value.map((f) => {
              const Icon = ICON[f.kind]
              return (
                <li key={followId(f)} className="max-w-full">
                  <button
                    type="button"
                    onClick={() => drop(f)}
                    aria-label={`Ne plus suivre ${f.label}`}
                    className="t-small inline-flex h-11 max-w-full items-center gap-1.5 rounded-full bg-accent-soft pl-3.5 pr-3 font-semibold text-accent transition-colors hover:text-ink"
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="truncate">{f.label}</span>
                    <X className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {known.length > 0 && (
        <>
          <p id={`${id}-connus`} className="t-small mt-6 font-semibold text-text-secondary">
            Des lieux connus
          </p>
          <div role="group" aria-labelledby={`${id}-connus`} className="mt-2 flex flex-wrap gap-2">
            {known.map((v) => {
              const mine = value.find((f) => followId(f) === followId(v))
              return (
                <Tile key={v.id} on={Boolean(mine)} onClick={() => (mine ? onRemove(mine) : onAdd(v))}>
                  {v.label}
                </Tile>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
