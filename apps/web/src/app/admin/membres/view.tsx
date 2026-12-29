'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { dayText, FILTERS, filterMembers, joinedThisWeek, type Member, type MemberFilter } from '@/lib/membres/liste'

const PAGE = 100
const s = (n: number) => (n > 1 ? 's' : '')
const COLUMNS = ['Membre', 'E-mail', 'Inscrit le', 'Vu pour la dernière fois', 'Sorties gardées', 'Lieux et artistes suivis', 'Lettre']

/** Les membres, les derniers inscrits d'abord. Recherche et filtres restent dans la page. */
export function MembersView({ total, members, nowIso }: { total: number; members: Member[]; nowIso: string }) {
  const now = new Date(nowIso)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<MemberFilter>('tous')
  const [shown, setShown] = useState(PAGE)
  const found = filterMembers(members, query, filter, now)
  const list = found.slice(0, shown)
  const week = members.filter((m) => joinedThisWeek(m, now)).length
  const narrowed = query.trim() !== '' || filter !== 'tous'
  const seen = (m: Member) => (m.seenAt ? dayText(m.seenAt, now) : 'pas encore')

  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 pt-8 md:pt-12">
      <h1 className="t-display text-ink">Membres</h1>
      <p className="t-body mt-2 text-text-secondary">
        {total.toLocaleString('fr-FR')} inscrit{s(total)} · {week} cette semaine. Visible par toi seul.
      </p>
      <input
        type="search"
        aria-label="Chercher un membre"
        placeholder="Un prénom ou un e-mail"
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setShown(PAGE)
        }}
        className="t-body mt-5 h-12 w-full max-w-[460px] rounded-full border border-border-strong bg-surface px-5 text-ink placeholder:text-text-muted focus:border-accent focus:outline-none"
      />
      <div role="group" aria-label="Filtrer" className="mt-3 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => {
              setFilter(f.value)
              setShown(PAGE)
            }}
            className={cn(
              't-small inline-flex min-h-11 items-center rounded-full border px-4 font-semibold transition-colors',
              filter === f.value ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink'
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
      <p role="status" className={cn('t-small mt-4 text-text-secondary', !narrowed && 'sr-only')}>
        {found.length} membre{s(found.length)}
      </p>

      <ul className="mt-5 divide-y divide-border border-t border-border lg:hidden">
        {list.map((m) => (
          <li key={m.id} className="py-3.5">
            <div className="flex items-baseline justify-between gap-3">
              <strong className="t-body min-w-0 truncate font-bold text-ink">{m.name}</strong>
              <span className="t-small shrink-0 text-text-muted">inscrit {/\d/.test(dayText(m.joinedAt, now)) ? 'le ' : ''}{dayText(m.joinedAt, now)}</span>
            </div>
            <p className="t-small break-all text-text-secondary">{m.email}</p>
            <p className="t-small mt-1 text-text-muted">
              Vu : {seen(m)} · {m.saved} gardée{s(m.saved)} · {m.follows} suivi{s(m.follows)}
              {m.letter && (
                <>
                  {' · '}
                  <span className="text-accent">Lettre</span>
                </>
              )}
            </p>
          </li>
        ))}
      </ul>

      <table className="t-body mt-5 hidden w-full border-collapse text-left text-text-secondary lg:table">
        <thead className="t-small text-text-muted">
          <tr>
            {COLUMNS.map((c) => (
              <th key={c} scope="col" className="py-2 pr-3 font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((m) => (
            <tr key={m.id} className="border-t border-border">
              <th scope="row" className="py-3 pr-3 font-bold text-ink">
                {m.name}
              </th>
              <td className="break-all py-3 pr-3">{m.email}</td>
              <td className="whitespace-nowrap py-3 pr-3">{dayText(m.joinedAt, now)}</td>
              <td className="py-3 pr-3">{seen(m)}</td>
              <td className="py-3 pr-3">{m.saved}</td>
              <td className="py-3 pr-3">{m.follows}</td>
              <td className={cn('py-3', m.letter && 'font-semibold text-accent')}>{m.letter ? 'Oui' : 'Non'}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {found.length === 0 && <p className="t-body mt-6 text-text-secondary">{narrowed ? 'Personne ne correspond.' : 'Personne n’est encore inscrit.'}</p>}
      {found.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className="t-small mt-6 inline-flex min-h-11 items-center rounded-full border border-border-strong px-4 font-semibold text-ink hover:border-ink">
          Voir les suivants
        </button>
      )}
      {total > members.length && <p className="t-small mt-4 text-text-muted">Les {members.length.toLocaleString('fr-FR')} derniers inscrits seulement.</p>}
    </div>
  )
}
