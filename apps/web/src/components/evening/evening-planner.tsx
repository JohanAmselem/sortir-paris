'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, LocateFixed, RefreshCw } from 'lucide-react'
import { EventCard } from '@/components/events/event-card'
import { ProposeButton } from '@/components/events/propose-button'
import { compterCritere, compterIdees } from '@/components/layout/page-counter'
import {
  BACK_TIMES,
  BUDGETS,
  MARGIN_MIN,
  PEOPLE,
  comparedReasons,
  leaveOptions,
  nextChoice,
  nothingTitle,
  pickThree,
  priceForPeople,
  tightLabel,
  timeline,
  type BackId,
  type BudgetId,
  type EveningChoice,
  type LeaveId,
} from '@/lib/evening/evening'
import { STATIONS, findStation, nearestStation } from '@/lib/evening/stations'
import { formatHour } from '@/lib/agenda-view'
import { track } from '@/lib/analytics'
import { useNearMe } from '@/lib/use-near-me'
import { cn } from '@/lib/utils'
import { proposeItem } from '@/lib/propose'
import type { EveningResponse, EveningUnlock } from '@/lib/api-v2/contract'

type When = 'tonight' | 'tomorrow'
interface Found {
  when: When
  from: string
  pool: EveningChoice[]
  shown: EveningChoice[]
  seen: string[]
  at: number
  budget: BudgetId
  back: BackId
  people: number
  unlock: EveningUnlock[]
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

const leaveLabel = (t: LeaveId) => (t === 'maintenant' ? 'Maintenant' : `${Number(t.slice(0, 2))} h${t.endsWith('00') ? '' : ` ${t.slice(2)}`}`)

export function EveningPlanner() {
  const [station, setStation] = useState('')
  const [budget, setBudget] = useState<BudgetId>('tous')
  const [back, setBack] = useState<BackId>('libre')
  const [leave, setLeave] = useState<LeaveId>('maintenant')
  const [people, setPeople] = useState(1)
  // Les heures passées ne se proposent plus ; lues dans le navigateur, où l'heure est la bonne.
  const [leaves, setLeaves] = useState<LeaveId[]>(['maintenant'])
  const [clock, setClock] = useState<Date | null>(null)
  const [found, setFound] = useState<Found | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { near, locate } = useNearMe()

  useEffect(() => {
    setStation(read<string>(() => window.localStorage, STATION_KEY) ?? '')
    const kept = read<Found>(() => window.sessionStorage, FOUND_KEY)
    if (kept?.shown?.length && kept.unlock && Date.now() - kept.at < KEEP_MS) setFound(kept)
    const tick = () => {
      setClock(new Date())
      setLeaves(leaveOptions(new Date()))
    }
    tick()
    const timer = setInterval(tick, 60_000)
    return () => clearInterval(timer)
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

  const search = async (when: When, change: Partial<Pick<EveningUnlock, 'budget' | 'back' | 'leave'>> = {}) => {
    // Une heure de départ passée entre-temps devient « maintenant ».
    const wanted = change.leave ?? leave
    const asked = { budget: change.budget ?? budget, back: change.back ?? back, leave: when === 'tonight' && !leaveOptions(new Date()).includes(wanted) ? ('maintenant' as const) : wanted }
    const from = findStation(station)
    if (!from) {
      setError(station.trim() ? 'On ne trouve pas cette station. Choisis-la dans la liste.' : 'Dis d’où tu pars.')
      document.getElementById('station')?.focus()
      return
    }
    setError(null)
    setStation(from.name)
    setBudget(asked.budget)
    setBack(asked.back)
    setLeave(asked.leave)
    setBusy(true)
    try {
      const res = await fetch(`/api/v2/evening?${new URLSearchParams({ from: from.slug, ...asked, when })}`)
      const body = (await res.json().catch(() => ({}))) as EveningResponse & { error?: string }
      if (!res.ok) throw new Error(body.error ?? 'La recherche a échoué. Réessaie dans un instant.')
      const shown = pickThree(body.choices)
      write(() => window.localStorage, STATION_KEY, from.name)
      keep({ when, from: from.name, pool: body.choices, shown, seen: shown.map((c) => c.event.id), at: Date.now(), budget: asked.budget, back: asked.back, people, unlock: body.unlock })
      compterIdees(shown.length)
      track('three_choices', { budget: asked.budget, back: asked.back, when, found: shown.length })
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

  const reasons = found ? comparedReasons(found.shown) : []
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
        <div className="grid grid-cols-2 gap-3">
          <Select label="On part à" id="depart" value={leave} onChange={(v) => setLeave(v as LeaveId)} options={leaves.map((t) => ({ value: t, label: leaveLabel(t) }))} />
          <Select label="On est" id="personnes" value={String(people)} onChange={(v) => setPeople(Number(v))} options={PEOPLE.map((n) => ({ value: String(n), label: String(n) }))} />
        </div>
        <Pills legend="Budget par personne" name="budget" options={BUDGETS} value={budget} onChange={setBudget} />
        <Pills legend="Rentrés avant" name="retour" options={BACK_TIMES} value={back} onChange={setBack} />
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
              ? nothingTitle(found.budget, found.back, found.when)
              : found.shown.length < 3
                ? `${found.shown.length === 1 ? 'Une sortie possible' : 'Deux sorties possibles'} ${label}`
                : `Trois sorties ${label}`}
          </h2>
          {found.shown.length > 0 && (
            <>
              <ul className="mt-4 grid gap-4 md:grid-cols-3" aria-live="polite">
                {found.shown.map((c, i) => (
                  <li key={c.event.id} className="flex flex-col rounded-2xl border border-border bg-surface p-3">
                    <EventCard event={{ ...c.event, reason: null }} variant="card" now={new Date(found.at)} priceText={priceForPeople(c.event, found.people)} />
                    {reasons[i] && <p className="t-small mt-3 inline-flex self-start rounded-full bg-accent-soft px-3 py-1 font-semibold text-accent">{reasons[i]}</p>}
                    <Timeline choice={c} from={found.from} />
                    {clock && tightLabel(c, clock) && (
                      <p className="t-small mt-2 font-semibold text-neon" role="status">
                        {tightLabel(c, clock)}
                      </p>
                    )}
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
              {found.shown.length > 1 && <ProposeButton key={found.shown.map((c) => c.event.id).join()} items={found.shown.map((c) => proposeItem(c.event, new Date(found.at)))} tone="accent" className="mt-6" />}
              <p className="t-small mt-4 text-text-muted">
                Trajets estimés depuis {found.from}, {MARGIN_MIN} minutes d’avance comprises. ≈ : une estimation. « Durée habituelle » : l’organisateur ne donne pas l’heure de fin.
              </p>
            </>
          )}
          {found.unlock.length > 0 && (
            <div className={found.shown.length ? 'mt-10' : 'mt-3'}>
              {found.shown.length > 0 && <h3 className="t-title3 text-ink">Pour en voir plus</h3>}
              <p className="t-body text-text-secondary">Change un seul critère :</p>
              <ul className="mt-3 max-w-xl">
                {found.unlock.map((u) => (
                  <li key={u.label} className="border-b border-border">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        compterCritere(u.when !== found.when ? 'date' : u.budget !== found.budget ? 'prix' : 'heure', `idees:${found.at}`)
                        void search(u.when, u)
                      }}
                      className="flex min-h-13 w-full items-center justify-between gap-3 py-3 text-left"
                    >
                      <span className="t-body font-semibold text-ink">{u.label}</span>
                      <span className="t-small flex shrink-0 items-center gap-2 font-semibold text-accent">
                        {u.count == null ? 'voir' : `${u.count} idée${u.count > 1 ? 's' : ''}`}
                        <ChevronRight className="h-4 w-4" aria-hidden />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="t-small mt-4 text-text-muted">On ne complète jamais avec une sortie hors budget ou trop tardive.</p>
            </div>
          )}
          {found.shown.length === 0 && found.unlock.length === 0 && (
            <Link href="/agenda" className="t-small mt-4 inline-flex h-11 items-center rounded-full border border-border-strong px-5 font-semibold text-ink hover:border-ink">
              Voir l’agenda
            </Link>
          )}
        </section>
      )}
    </>
  )
}

/** Dernier départ, début, fin, retour : le calcul est montré, pas à refaire (TRO-001). */
function Timeline({ choice, from }: { choice: EveningChoice; from: string }) {
  const t = timeline(choice)
  const rows: Array<[string, string, string | null]> = [
    [formatHour(t.leave), 'Dernier départ', `${choice.travelMin} min + ${MARGIN_MIN} d’avance`],
    [formatHour(t.start), 'Début', null],
    t.end ? [`${t.endKnown ? '' : '≈ '}${formatHour(t.end)}`, 'Fin', t.endKnown ? null : 'durée habituelle'] : ['Tard', 'Fin', 'l’heure n’est pas annoncée'],
    ...(t.back ? [[`≈ ${formatHour(t.back)}`, `De retour à ${from}`, null] as [string, string, null]] : []),
  ]
  return (
    <dl className="t-small mt-3 flex-1 space-y-1.5 rounded-xl border border-border p-3">
      {rows.map(([hour, what, note]) => (
        <div key={what} className="grid grid-cols-[4.75rem_1fr] gap-2">
          <dt className="col-start-2 row-start-1 text-text-secondary">
            {what}
            {note && <span className="text-text-muted"> {note}</span>}
          </dt>
          <dd className="col-start-1 row-start-1 whitespace-nowrap font-bold tabular-nums text-ink">{hour}</dd>
        </div>
      ))}
    </dl>
  )
}

function Select({ label, id, value, options, onChange }: { label: string; id: string; value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="t-body font-semibold text-ink">
        {label}
      </label>
      <div className="relative mt-2">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="t-body h-12 w-full appearance-none rounded-xl border border-border-strong bg-field pl-4 pr-10 text-ink focus:border-accent focus:outline-none"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" aria-hidden />
      </div>
    </div>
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
