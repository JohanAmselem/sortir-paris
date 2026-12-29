import Link from 'next/link'
import { ArrowRight, ChevronRight } from 'lucide-react'
import { ChoiceLink } from './choice-link'
import { EventCard } from './event-card'
import type { CritereChange } from '@/lib/api-v2/contract'
import type { CardEvent } from '@/lib/events/types'
import { cn } from '@/lib/utils'

/** Titre de section : un titre, un lien « Tout voir » à droite. Plus de surtitre en série. */
export function SectionHeader({
  title,
  sub,
  href,
  linkLabel = 'Tout voir',
  id,
  className,
}: {
  title: string
  sub?: string
  href?: string
  linkLabel?: string
  id?: string
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-x-4', className)}>
      <h2 id={id} className="t-title2 min-w-0 text-ink">
        {title}
      </h2>
      {href && (
        <Link href={href} className="t-small inline-flex min-h-11 shrink-0 items-center gap-1 font-semibold text-accent hover:text-accent-hover">
          {linkLabel}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      )}
      {sub && <p className="t-small w-full text-text-muted">{sub}</p>}
    </div>
  )
}

/** Rail horizontal de cartes (défile au doigt sur mobile, grille sur grand écran). */
export function EventRail({
  events,
  now,
  className,
  dateBox = false,
}: {
  events: CardEvent[]
  now: Date
  className?: string
  dateBox?: boolean
}) {
  return (
    <ul className={cn('rail scrollbar-hide pb-2 lg:mx-0 lg:grid lg:grid-cols-4 lg:gap-x-5 lg:gap-y-8 lg:overflow-visible lg:px-0', className)}>
      {events.map((e) => (
        <li key={e.id} className="w-[min(220px,62vw)] sm:w-[260px] lg:w-auto">
          <EventCard event={e} variant="card" now={now} dateBox={dateBox} />
        </li>
      ))}
    </ul>
  )
}

/** Liste de lignes (vignette de 72 px). */
export function EventList({ events, now, className, timeOnly = false }: { events: CardEvent[]; now: Date; className?: string; timeOnly?: boolean }) {
  return (
    <ul className={cn('divide-y divide-border', className)}>
      {events.map((e) => (
        <li key={e.id}>
          <EventCard event={e} variant="row" now={now} timeOnly={timeOnly} />
        </li>
      ))}
    </ul>
  )
}

export function EmptyState({
  title,
  children,
  choices,
  actions,
  className,
}: {
  title: string
  children?: React.ReactNode
  /** Une liste de choix avec leur nombre (« Humour ce soir, payant aussi · 12 sorties »). */
  choices?: Array<{ href: string; label: string; note: string; change?: CritereChange }>
  actions?: Array<{ href: string; label: string }>
  className?: string
}) {
  return (
    <div className={cn('rounded-2xl border border-dashed border-border-strong px-5 py-10 text-center', className)}>
      <p className="t-title2 text-ink">{title}</p>
      {children && <div className="t-body mx-auto mt-2 max-w-md text-text-secondary">{children}</div>}
      {choices && choices.length > 0 && (
        <ul className="mx-auto mt-4 max-w-md divide-y divide-border text-left">
          {choices.map((c) => (
            <li key={c.href}>
              <ChoiceLink href={c.href} change={c.change} className="t-body flex min-h-14 items-center justify-between gap-4 py-2 font-semibold text-ink hover:text-accent">
                <span className="min-w-0">{c.label}</span>
                <span className="t-small flex shrink-0 items-center gap-1 font-semibold text-accent">
                  {c.note}
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </span>
              </ChoiceLink>
            </li>
          ))}
        </ul>
      )}
      {actions && actions.length > 0 && (
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {actions.map((a) => (
            <Link
              key={a.href}
              href={a.href}
              className="t-small inline-flex h-11 items-center rounded-full border border-border-strong px-4 font-semibold text-ink transition-colors hover:border-ink"
            >
              {a.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

/** Quand une source de données a échoué : jamais d'erreur brute. */
export function DataUnavailable({ className }: { className?: string }) {
  return (
    <div className={cn('t-body rounded-xl border border-border bg-surface p-4 text-text-secondary', className)} role="status">
      Cette sélection n’a pas pu être chargée. Recharge la page dans un instant.
    </div>
  )
}

/** En-tête de page simple (pages de référencement, lieux, compte). */
export function PageIntro({ kicker, title, children, className }: { kicker?: string | null; title: string; children?: React.ReactNode; className?: string }) {
  return (
    <header className={cn('pb-5 pt-6 md:pt-10', className)}>
      {kicker && <p className="t-micro text-text-muted">{kicker}</p>}
      <h1 className="t-display mt-1 text-ink">{title}</h1>
      {children && <div className="t-body mt-3 max-w-2xl text-text-secondary">{children}</div>}
    </header>
  )
}
