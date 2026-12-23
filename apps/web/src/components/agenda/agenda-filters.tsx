import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { agendaHref, quickWhens, withParam, type MonthLink } from '@/lib/agenda-view'
import { ARRONDISSEMENTS, CATEGORIES, CATEGORY_BY_SLUG, INTENTS } from '@/lib/events/taxonomy'
import { GENRES, MUSIC_CATEGORIES } from '@/lib/tastes'
import { cn } from '@/lib/utils'

/**
 * Une seule ligne : Quand · Quoi · Filtres. Des liens, sans JavaScript : chaque
 * choix garde les autres. Un seul menu ouvert à la fois (attribut `name`).
 */
export function AgendaFilters({ state, whenLabel, months }: { state: URLSearchParams; whenLabel: string | null; months: MonthLink[] }) {
  const cats = (state.get('cat') ?? '').split(',').filter(Boolean)
  const genres = (state.get('genre') ?? '').split(',').filter(Boolean)
  const free = state.get('free') === '1'
  const max = state.get('max')
  const zone = state.get('zone')
  const arr = (state.get('arr') ?? '').split(',').filter(Boolean)
  const moods = (state.get('mood') ?? '').split(',').filter(Boolean)

  const href = (changes: Record<string, string | null>) => {
    let p = state
    for (const [k, v] of Object.entries(changes)) p = withParam(p, k, v)
    return agendaHref(p)
  }
  const swap = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]).join(',') || null

  const what = cats.length === 1 ? (CATEGORY_BY_SLUG[cats[0]]?.plural ?? 'Quoi') : cats.length > 1 ? `${cats.length} envies` : 'Quoi'
  const more = Number(free || Boolean(max)) + Number(arr.length > 0 || Boolean(zone)) + moods.length

  return (
    <div className="relative grid grid-cols-3 gap-2 sm:flex">
      <Menu label={whenLabel ?? 'Quand'} title="Quand" active={Boolean(state.get('when'))}>
        <Options items={quickWhens(state)} />
        {months.length > 0 && (
          <>
            <Heading>Plus tard</Heading>
            <Options items={months.map((m) => ({ label: m.label, note: m.n.toLocaleString('fr-FR'), href: m.href, on: m.active }))} />
          </>
        )}
      </Menu>
      <Menu label={what} title="Quoi" active={cats.length > 0}>
        <Options
          items={[
            { label: 'De tout', href: href({ cat: null, genre: null }), on: cats.length === 0 },
            ...CATEGORIES.map((c) => ({ label: c.plural, href: href({ cat: c.slug, genre: null }), on: cats.length === 1 && cats[0] === c.slug })),
          ]}
        />
        {cats.some((c) => MUSIC_CATEGORIES.includes(c)) && (
          <>
            <Heading>Quelle musique ?</Heading>
            <Options items={GENRES.map((g) => ({ label: g.label, href: href({ genre: swap(genres, g.slug) }), on: genres.includes(g.slug) }))} />
          </>
        )}
      </Menu>
      <Menu label={more ? `Filtres (${more})` : 'Filtres'} title="Filtres" active={more > 0}>
        <Heading first>Prix</Heading>
        <Options
          items={[
            { label: 'Tous les prix', href: href({ free: null, max: null }), on: !free && !max },
            { label: 'Gratuit', href: href({ free: '1', max: null }), on: free },
            { label: 'Moins de 20 €', href: href({ free: null, max: '20' }), on: max === '20' },
            { label: 'Moins de 50 €', href: href({ free: null, max: '50' }), on: max === '50' },
          ]}
        />
        <Heading>Quartier</Heading>
        <Options
          items={[
            { label: 'Partout', href: href({ zone: null, arr: null }), on: !arr.length && !zone },
            { label: 'Paris', href: href({ zone: 'paris', arr: null }), on: zone === 'paris' && !arr.length },
            { label: 'Proche banlieue', href: href({ zone: 'banlieue', arr: null }), on: zone === 'banlieue' },
          ]}
        />
        <ul className="mt-2 grid grid-cols-5 gap-1.5">
          {ARRONDISSEMENTS.map((a) => (
            <li key={a}>
              <Link
                rel="nofollow"
                prefetch={false}
                href={href({ arr: swap(arr, a), zone: null })}
                aria-current={arr.includes(a) ? 'true' : undefined}
                className={cn(
                  't-small flex h-11 items-center justify-center rounded-lg border font-semibold',
                  arr.includes(a) ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink'
                )}
              >
                {a}
              </Link>
            </li>
          ))}
        </ul>
        <Heading>Ambiance</Heading>
        <Options items={INTENTS.map((i) => ({ label: i.label, href: href({ mood: swap(moods, i.slug) }), on: moods.includes(i.slug) }))} />
      </Menu>
    </div>
  )
}

function Heading({ children, first = false }: { children: React.ReactNode; first?: boolean }) {
  return <p className={cn('t-micro text-text-muted', !first && 'mt-4')}>{children}</p>
}

function Menu({ label, active, title, children }: { label: string; active: boolean; title: string; children: React.ReactNode }) {
  return (
    <details name="agenda-filtre" className="group min-w-0">
      <summary
        className={cn(
          't-small flex h-11 cursor-pointer list-none items-center justify-center gap-1 rounded-full border px-3 font-semibold transition-colors sm:px-4 [&::-webkit-details-marker]:hidden',
          active ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink'
        )}
      >
        {label !== title && <span className="sr-only">{title} : </span>}
        <span className="truncate">{label}</span>
        <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div
        className="absolute inset-x-0 top-full z-30 mt-2 max-h-[65vh] overflow-y-auto rounded-2xl border border-border-strong bg-surface p-4 shadow-xl sm:w-[400px] sm:right-auto"
      >
        {children}
      </div>
    </details>
  )
}

function Options({ items }: { items: Array<{ label: string; href: string; on: boolean; note?: string }> }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {items.map((it) => (
        <li key={it.label}>
          <Link
            // Seules les adresses propres (/agenda/2027-03) sont à suivre par les moteurs.
            rel={it.href.includes('?') ? 'nofollow' : undefined}
            prefetch={it.href.includes('?') ? false : undefined}
            href={it.href}
            aria-current={it.on ? 'true' : undefined}
            className={cn(
              't-small inline-flex h-11 items-center gap-1.5 rounded-full border px-4 font-semibold transition-colors',
              it.on ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink'
            )}
          >
            {it.label}
            {it.note && <span className={cn('font-normal', it.on ? 'text-paper' : 'text-text-muted')}>{it.note}</span>}
          </Link>
        </li>
      ))}
    </ul>
  )
}
