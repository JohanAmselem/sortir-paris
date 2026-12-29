import type { Metadata } from 'next'
import Link from 'next/link'
import { Search } from 'lucide-react'
import { DataUnavailable, EmptyState, PageIntro } from '@/components/events/blocks'
import { ARRONDISSEMENTS } from '@/lib/events/taxonomy'
import { listingMetadata } from '@/lib/seo'
import { getActiveVenues, type VenueSummary } from '@/lib/venues'
import { filterVenues, OUTSIDE, VENUES_PER_PAGE } from '@/lib/venues-list'
import { cn } from '@/lib/utils'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? ''

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return listingMetadata(
    '/lieux',
    'Lieux culturels à Paris : salles, musées, clubs',
    'Les salles de concert, théâtres, musées, galeries et clubs parisiens qui ont des sorties à venir, par quartier.',
    await searchParams
  )
}

/** Recherche, quartier et pages de 50 : des liens et un formulaire, sans JavaScript. */
export default async function LieuxPage({ searchParams }: Props) {
  const sp = await searchParams
  const q = one(sp.q).slice(0, 80)
  const arr = [...ARRONDISSEMENTS, OUTSIDE].find((a) => a === one(sp.arr)) ?? null
  let all: VenueSummary[] = []
  let failed = false
  try {
    // Même cache que le plan du site : tous les lieux qui ont quelque chose à venir.
    all = await getActiveVenues(6000)
  } catch {
    failed = true
  }
  const list = filterVenues(all, { q, arr })
  const pages = Math.max(1, Math.ceil(list.length / VENUES_PER_PAGE))
  const page = Math.min(Math.max(Math.trunc(Number(one(sp.page))) || 1, 1), pages)
  const shown = list.slice((page - 1) * VENUES_PER_PAGE, page * VENUES_PER_PAGE)

  const href = (changes: { arr?: string | null; page?: number }) => {
    const p = new URLSearchParams()
    const nextArr = changes.arr === undefined ? arr : changes.arr
    if (q) p.set('q', q)
    if (nextArr) p.set('arr', nextArr)
    if (changes.page && changes.page > 1) p.set('page', String(changes.page))
    return p.size ? `/lieux?${p}` : '/lieux'
  }
  const pill = (on: boolean) =>
    cn('t-small inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-full border px-4 font-semibold transition-colors', on ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink')

  return (
    <div className="px-4">
      <PageIntro title="Les lieux" />
      {failed ? (
        <DataUnavailable />
      ) : (
        <>
          <form role="search" aria-label="Rechercher un lieu" action="/lieux" className="relative max-w-2xl">
            <label htmlFor="recherche-lieu" className="sr-only">
              Chercher un lieu
            </label>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-text-muted" aria-hidden />
            <input
              id="recherche-lieu"
              name="q"
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              defaultValue={q}
              maxLength={80}
              placeholder="Le nom d’un lieu"
              className="t-body h-13 w-full rounded-2xl border border-border-strong bg-field pl-12 pr-4 text-ink placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
            {arr && <input type="hidden" name="arr" value={arr} />}
          </form>
          <nav aria-label="Quartier" className="scrollbar-hide -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
            <Link href={href({ arr: null })} aria-current={!arr ? 'true' : undefined} className={pill(!arr)}>
              Partout
            </Link>
            {[...ARRONDISSEMENTS, OUTSIDE].map((a) => (
              <Link key={a} href={href({ arr: a })} aria-current={arr === a ? 'true' : undefined} className={pill(arr === a)}>
                {a}
              </Link>
            ))}
          </nav>
          <p className="t-small mt-4 text-text-secondary">
            <strong className="font-bold text-ink">
              {list.length.toLocaleString('fr-FR')} {list.length > 1 ? 'lieux' : 'lieu'}
            </strong>
            , les plus actifs d’abord
          </p>
          {shown.length === 0 ? (
            <EmptyState className="mt-4" title="Aucun lieu de ce nom" actions={[{ href: '/lieux', label: 'Tous les lieux' }]}>
              Ou bien il n’a rien d’annoncé en ce moment.
            </EmptyState>
          ) : (
            <ul className="mt-2 grid grid-cols-1 gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((v) => (
                <li key={v.slug} className="min-w-0 border-b border-border">
                  <Link href={`/lieux/${v.slug}`} prefetch={false} className="flex min-h-12 items-baseline justify-between gap-3 py-3 hover:text-accent">
                    <span className="t-body min-w-0 truncate font-semibold text-ink">
                      {v.name}
                      {!arr && v.arrondissement && <span className="font-normal text-text-muted"> · {v.arrondissement}</span>}
                    </span>
                    <span className="t-small shrink-0 text-text-muted">{v.upcoming} à venir</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {pages > 1 && (
            <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-3">
              {page > 1 && (
                <Link href={href({ page: page - 1 })} rel="prev" className={pill(false)}>
                  Précédents
                </Link>
              )}
              <span className="t-small text-text-muted">
                {page} sur {pages}
              </span>
              {page < pages && (
                <Link href={href({ page: page + 1 })} rel="next" className={pill(false)}>
                  Suivants
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  )
}
