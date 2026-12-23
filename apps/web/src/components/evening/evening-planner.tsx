'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Loader2, LocateFixed, RefreshCw } from 'lucide-react'
import { EventCard } from '@/components/events/event-card'
import { PollButton } from '@/components/events/poll-button'
import { BACK_TIMES, BUDGETS, distinctReasons, nextChoice, pickThree, type BackId, type BudgetId, type EveningChoice } from '@/lib/evening/evening'
import { STATIONS, findStation, nearestStation } from '@/lib/evening/stations'
import { formatHour } from '@/lib/agenda-view'
import { track } from '@/lib/analytics'
import { useNearMe } from '@/lib/use-near-me'
import { cn } from '@/lib/utils'
import type { EveningResponse } from '@/lib/api-v2/contract'

type When = 'tonight' | 'tomorrow'
interface Found {
  when: When
  from: string
  pool: EveningChoice[]
  shown: EveningChoice[]
  seen: string[]
  at: number
}

const STATION_KEY = 'paname:station'
const FOUND_KEY = 'paname:trois-choix'
/** Après la connexion, on retrouve ses trois choix ; plus tard, ils ont vieilli. */
const KEEP_MS = 45 * 60_000

const read = <T,>(store: () => Storage, key: string): T | null => {
  try {
    return JSON.parse(store().getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}
const write = (store: () => Storage, key: string, value: unknown) => {
  try {
    store().setItem(key, JSON.stringify(value))
  } catch {}
}

/** « Fin vers 22 h » quand la source ne la donne pas ; « Fin à 22 h » sinon. */
function endLabel(c: EveningChoice): string {
  if (!c.endsAt) return 'jusque tard'
  return `fin ${c.endKnown ? 'à' : 'vers'} ${formatHour(new Date(c.endsAt))}`
}

export function EveningPlanner() {
  const [station, setStation] = useState('')
  const [budget, setBudget] = useState<BudgetId>('tous')
  const [back, setBack] = useState<BackId>('libre')
  const [found, setFound] = useState<Found | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { near, locate } = useNearMe()

  useEffect(() => {
    setStation(read<string>(() => window.localStorage, STATION_KEY) ?? '')
    const kept = read<Found>(() => window.sessionStorage, FOUND_KEY)
    if (kept?.shown?.length && Date.now() - kept.at < KEEP_MS) setFound(kept)
  }, [])

  const keep = (next: Found) => {
    setFound(next)
    write(() => window.sessionStorage, FOUND_KEY, next)
  }

  const useMyPosition = async () => {
    setError(null)
    const pos = await locate()
    if (!pos) return
    // La position reste sur l'appareil : seule la station part.
    const s = nearestStation(pos)
    if (s) setStation(s.name)
    else setError('Aucune station près de toi. Choisis-en une dans la liste.')
  }

  const search = async (when: When) => {
    const from = findStation(station)
    if (!from) {
      setError(station.trim() ? 'On ne trouve pas cette station. Choisis-la dans la liste.' : 'Dis d’où tu pars.')
      document.getElementById('station')?.focus()
      return
    }
    setError(null)
    setStation(from.name)
    setBusy(true)
    try {
      const res = await fetch(`/api/v2/evening?${new URLSearchParams({ from: from.slug, budget, back, when })}`)
      const body = (await res.json().catch(() => ({}))) as EveningResponse & { error?: string }
      if (!res.ok) throw new Error(body.error ?? 'La recherche a échoué. Réessaie dans un instant.')
      const shown = pickThree(body.choices)
      write(() => window.localStorage, STATION_KEY, from.name)
      keep({ when, from: from.name, pool: body.choices, shown, seen: shown.map((c) => c.event.id), at: Date.now() })
      track('three_choices', { budget, back, when, found: shown.length })
      requestAnimationFrame(() => {
        const title = document.getElementById('resultat')
        title?.focus({ preventScroll: true })
        title?.scrollIntoView({ block: 'start' })
      })
    } catch (err) {
      setError(err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const swap = (i: number) => {
    if (!found) return
    const kept = found.shown.filter((_, k) => k !== i)
    let seen = found.seen
    let next = nextChoice(found.pool, kept, new Set(seen))
    if (!next) {
      // Tout a été montré : on repart du début, sans remettre celle qu'on vient de refuser.
      seen = found.shown.map((c) => c.event.id)
      next = nextChoice(found.pool, kept, new Set(seen))
    }
    if (!next) return
    track('three_choices_swap')
    keep({ ...found, shown: found.shown.map((c, k) => (k === i ? next! : c)), seen: [...seen, next.event.id] })
  }

  const reasons = found ? distinctReasons(found.shown) : []
  const canSwap = Boolean(found && found.pool.length > found.shown.length)
  const label = found?.when === 'tomorrow' ? 'demain soir' : 'ce soir'

  return (
    <>
      <form
        className="mt-6 space-y-5 rounded-2xl border border-border bg-surface p-4 md:p-6"
        onSubmit={(e) => {
          e.preventDefault()
          search('tonight')
        }}
      >
        <div>
          <label htmlFor="station" className="t-body font-semibold text-ink">
            Je pars de
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="station"
              list="stations"
              value={station}
              onChange={(e) => setStation(e.target.value)}
              placeholder="Une station : République"
              autoComplete="off"
              className="t-body h-12 min-w-0 flex-1 rounded-xl border border-border-strong bg-field px-4 text-ink placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
            <datalist id="stations">
              {STATIONS.map((s) => (
                <option key={s.slug} value={s.name} />
              ))}
            </datalist>
            <button
              type="button"
              onClick={useMyPosition}
              disabled={near.status === 'loading'}
              aria-label="Prendre la station la plus proche de moi"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-strong text-ink hover:border-ink disabled:opacity-60"
            >
              {near.status === 'loading' ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <LocateFixed className="h-5 w-5" aria-hidden />}
            </button>
          </div>
          {near.status === 'error' && <p className="t-small mt-2 text-text-secondary">{near.message}</p>}
        </div>
        <Pills legend="Budget maximum" name="budget" options={BUDGETS} value={budget} onChange={setBudget} />
        <Pills legend="Rentré avant" name="retour" options={BACK_TIMES} value={back} onChange={setBack} />
        <button
          type="submit"
          disabled={busy}
          className="t-body inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-6 font-bold text-paper hover:bg-ink-soft disabled:opacity-60 sm:w-auto"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Trouver trois sorties
        </button>
        {error && (
          <p className="t-small text-error" role="alert">
            {error}
          </p>
        )}
      </form>

      {found && (
        <section aria-labelledby="resultat" className={cn('mt-10', busy && 'opacity-60')}>
          <h2 id="resultat" tabIndex={-1} className="t-title2 scroll-mt-20 text-ink focus:outline-none">
            {found.shown.length === 0
              ? `Rien ne va avec tes critères ${label}`
              : found.shown.length < 3
                ? `${found.shown.length === 1 ? 'Une sortie possible' : 'Deux sorties possibles'} ${label}`
                : `Trois sorties ${label}`}
          </h2>
          {found.shown.length === 0 ? (
            <div className="mt-3">
              <p className="t-body text-text-secondary">
                {found.when === 'tonight' ? 'Rentre un peu plus tard, augmente le budget, ou regarde demain.' : 'Rentre un peu plus tard ou augmente le budget.'}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {found.when === 'tonight' && (
                  <button type="button" onClick={() => search('tomorrow')} disabled={busy} className="t-small inline-flex h-11 items-center rounded-full bg-ink px-5 font-bold text-paper hover:bg-ink-soft">
                    Voir demain soir
                  </button>
                )}
                <Link href="/ce-soir" className="t-small inline-flex h-11 items-center rounded-full border border-border-strong px-5 font-semibold text-ink hover:border-ink">
                  Tout ce soir
                </Link>
              </div>
            </div>
          ) : (
            <>
              <ul className="mt-4 grid gap-4 md:grid-cols-3" aria-live="polite">
                {found.shown.map((c, i) => (
                  <li key={c.event.id} className="flex flex-col rounded-2xl border border-border bg-surface p-3">
                    <EventCard event={{ ...c.event, reason: null }} variant="card" now={new Date(found.at)} />
                    {reasons[i] && <p className="t-small mt-3 inline-flex self-start rounded-full bg-accent-soft px-3 py-1 font-semibold text-accent">{reasons[i]}</p>}
                    <p className="t-small mt-2 flex-1 text-text-secondary">
                      Environ {c.travelMin} min de trajet · {endLabel(c)}
                    </p>
                    {canSwap && (
                      <button
                        type="button"
                        onClick={() => swap(i)}
                        className="t-small mt-3 inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border-strong font-semibold text-ink hover:border-ink"
                      >
                        <RefreshCw className="h-4 w-4" aria-hidden />
                        Changer celle-ci
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {found.shown.length > 1 && <PollButton key={found.shown.map((c) => c.event.id).join()} eventIds={found.shown.map((c) => c.event.id)} className="mt-6" />}
              <p className="t-small mt-4 text-text-muted">
                Trajets estimés depuis {found.from}. « Fin vers » est une durée habituelle, quand l’organisateur ne donne pas l’heure de fin.
              </p>
            </>
          )}
        </section>
      )}
    </>
  )
}

function Pills<T extends string>({ legend, name, options, value, onChange }: { legend: string; name: string; options: ReadonlyArray<{ id: T; label: string }>; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="t-body font-semibold text-ink">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o.id}
            className={cn(
              't-small inline-flex h-11 cursor-pointer items-center rounded-full border px-3.5 font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
              value === o.id ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink'
            )}
          >
            <input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} className="sr-only" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
