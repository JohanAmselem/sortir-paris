'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { premier } from '@/lib/agenda-view'
import { typo } from '@/lib/format'
import { groupRows, isOneDay, listParams, rowTime, type ListTab, type MapRow, type MapRows } from '@/lib/map-list'
import { listHref } from '@/lib/map-link'
import { cn } from '@/lib/utils'

const STEP = 40

export interface RowsState {
  data: MapRows | null
  error: boolean
  retry: () => void
}

/** Les sorties de la période : une lecture par choix de filtres, gardée tant que la page est ouverte. */
export function useMapRows(filters: string, tab: ListTab, wanted: boolean): RowsState {
  const url = useMemo(() => `/api/map/list?${listParams(new URLSearchParams(filters), tab)}`, [filters, tab])
  const [kept, setKept] = useState<Record<string, MapRows>>({})
  const [failed, setFailed] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const known = Boolean(kept[url])

  useEffect(() => {
    if (known || !wanted) return
    const ac = new AbortController()
    setFailed(null)
    fetch(url, { signal: ac.signal })
      .then((r) => (r.ok ? (r.json() as Promise<MapRows>) : Promise.reject(new Error(String(r.status)))))
      .then((data) => setKept((k) => ({ ...k, [url]: data })))
      .catch((e) => {
        if (e?.name !== 'AbortError') setFailed(url)
      })
    return () => ac.abort()
  }, [url, known, wanted, attempt])

  return { data: kept[url] ?? null, error: failed === url, retry: useCallback(() => setAttempt((n) => n + 1), []) }
}

interface Props {
  list: RowsState
  /** Les lignes de la zone, ou null pendant le chargement. */
  rows: MapRow[] | null
  /** « dans cette zone », « à moins de 1,5 km de République ». */
  place: string
  /** Quoi faire quand il n'y a rien. */
  hint: string
  when: string
  filters: URLSearchParams
  tabs: { tab: ListTab; onTab: (t: ListTab) => void } | null
  now: Date
  showCount?: boolean
  className?: string
}

const TABS: Array<[ListTab, string]> = [
  ['outings', 'Sorties'],
  ['cinema', 'Cinéma'],
]

/** « 114 sorties dans cette zone ». Pas de total quand la liste s'arrête avant la fin de la période. */
export function countLine(n: number, tab: ListTab, more: boolean, place: string): string {
  if (more) return `${tab === 'cinema' ? 'Séances' : 'Sorties'} ${place}`
  return `${n.toLocaleString('fr-FR')} ${tab === 'cinema' ? 'séance' : 'sortie'}${n > 1 ? 's' : ''} ${place}`
}

export function OutingList({ list, rows, place, hint, when, filters, tabs, now, showCount, className }: Props) {
  const [shown, setShown] = useState(STEP)
  const tab = tabs?.tab
  const groups = useMemo(() => {
    let left = shown
    return groupRows(rows ?? [], now, isOneDay(when)).flatMap((g) => {
      const part = g.rows.slice(0, left)
      left -= part.length
      return part.length ? [{ ...g, rows: part }] : []
    })
  }, [rows, now, when, shown])
  // Une autre liste repart du début ; bouger la carte garde ce qu'on a déplié.
  useEffect(() => setShown(STEP), [when, tab])

  return (
    <div className={cn('pb-6', className)}>
      {tabs && (
        <div role="group" aria-label="Quoi ?" className="flex gap-2 pb-1 pt-3">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tabs.tab === id}
              onClick={() => tabs.onTab(id)}
              className={cn('t-small h-11 rounded-full border px-4 font-semibold transition-colors', tabs.tab === id ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink')}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {list.error ? (
        <p className="t-body py-4 text-text-secondary" role="alert">
          La liste ne répond pas.{' '}
          <button type="button" onClick={list.retry} className="-my-3 inline-flex min-h-11 items-center font-semibold text-accent underline">
            Réessayer
          </button>
        </p>
      ) : !list.data || !rows ? (
        <div className="space-y-3 py-4" role="status" aria-label="Chargement des sorties">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-[52px] rounded-xl" />
          ))}
        </div>
      ) : (
        <>
          <p className={cn('t-small text-text-secondary', showCount ? 'pt-2' : 'sr-only')} role="status">
            {rows.length === 0 ? '' : countLine(rows.length, tab ?? 'outings', list.data.more, place)}
          </p>
          {rows.length === 0 && (
            <p className="t-body py-4 text-text-secondary">
              Aucune {tab === 'cinema' ? 'séance' : 'sortie'} {place}. {hint}
            </p>
          )}
          {groups.map((g) => (
            <section key={g.key} aria-label={g.label ?? undefined}>
              {g.label && <h3 className="t-small pt-4 font-semibold text-text-secondary">{g.label}</h3>}
              <ul className="divide-y divide-border">
                {g.rows.map((r) => (
                  <Row key={r.slug + r.start} r={r} now={now} />
                ))}
              </ul>
            </section>
          ))}
          {rows.length > shown && (
            <button type="button" onClick={() => setShown((n) => n + STEP)} className="t-small mt-4 inline-flex min-h-11 items-center rounded-full border border-border-strong px-5 font-semibold text-ink hover:border-ink">
              Voir la suite
            </button>
          )}
          {list.data.more && rows.length <= shown && (
            <p className="t-small mt-4 text-text-secondary">
              La suite de cette période est dans{' '}
              <Link href={listHref(filters)} className="font-semibold text-accent underline">
                l’agenda
              </Link>
              .
            </p>
          )}
        </>
      )}
    </div>
  )
}

function Row({ r, now }: { r: MapRow; now: Date }) {
  const time = rowTime(r, now)
  return (
    <li>
      <Link href={`/evenements/${r.slug}`} className="group grid min-h-12 grid-cols-[4.375rem_1fr_auto] items-center gap-x-1 py-3">
        <span className={cn('font-semibold text-accent', /^\d/.test(time) ? 't-body' : 't-small pr-2')}>{time}</span>
        <span className="min-w-0">
          <span className="t-body block truncate font-semibold text-ink group-hover:underline">{typo(r.title)}</span>
          <span className="t-small block truncate text-text-secondary">{[r.venue, r.area && premier(r.area)].filter(Boolean).join(' · ')}</span>
        </span>
        <span className={cn('t-small max-w-28 pl-2 text-right font-semibold', r.tone === 'free' ? 'text-free' : r.tone === 'unknown' ? 'text-text-secondary' : 'text-ink')}>{r.price}</span>
      </Link>
    </li>
  )
}
