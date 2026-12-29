'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import { ChevronRight, Dices, Loader2 } from 'lucide-react'
import { EventCard } from '@/components/events/event-card'
import { SectionHeader } from '@/components/events/blocks'
import { SiteSearch } from '@/components/search/site-search'
import { countLabel } from '@/lib/agenda-view'
import { parisISODate } from '@/lib/paris-time'
import type { HomeV2Response, HomeWhen } from '@/lib/api-v2/contract'
import type { CardEvent } from '@/lib/events/types'
import { cn } from '@/lib/utils'

interface Choice {
  id: HomeWhen
  label: string
  title: string
  /** « 43 sorties ce soir », « 2 sorties encore en cours » */
  suffix: string
  href: string
  more: string
}

const TONIGHT: Choice = { id: 'tonight', label: 'Ce soir', title: 'Ce soir à Paris', suffix: 'ce soir', href: '/ce-soir', more: 'Tout ce soir' }
const WEEKEND: Choice = { id: 'weekend', label: 'Week-end', title: 'Ce week-end à Paris', suffix: 'ce week-end', href: '/ce-week-end', more: 'Tout le week-end' }

/** Les pastilles de temps. De minuit à 4 h : cette nuit d'abord, puis le soir qui vient, avec son jour (SOR-002). */
function choices(initial: HomeWhen, now: Date): Choice[] {
  const evening: Choice = { ...TONIGHT, id: 'evening', href: '/ce-soir?when=evening' }
  if (initial === 'evening') return [evening, WEEKEND]
  if (initial !== 'night') return [TONIGHT, WEEKEND]
  const day = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long' }).format(now)
  return [{ id: 'night', label: 'Cette nuit', title: 'Cette nuit à Paris', suffix: 'encore en cours', href: '/ce-soir', more: 'Tout cette nuit' }, { ...evening, label: `Ce soir, ${day}` }]
}

interface Slice {
  picks: CardEvent[]
  count: number
  ongoing?: number
  picksTitle?: string
}

interface HomeTopProps {
  initial: Pick<HomeV2Response, 'when' | 'picks' | 'count' | 'ongoing' | 'picksTitle'>
  /** « Lundi 23 novembre », « Du vendredi 27 au dimanche 29 novembre »… */
  dateLines: Record<HomeWhen, string>
  nowIso: string
  /** L'accueil n'a pas pu être lu : ne pas dire qu'il n'y a plus rien. */
  failed?: boolean
}

/**
 * Haut de l'accueil : « Ce soir à Paris », la recherche, les pastilles de temps
 * (qui changent « Notre choix » en place, via /api/v2/home), Notre choix, puis Trois idées.
 * La première carte tient entière sur un téléphone de 390 × 844 (ACC-004).
 */
export function HomeTop({ initial, dateLines, nowIso, failed = false }: HomeTopProps) {
  const [when, setWhen] = useState<HomeWhen>(initial.when)
  const [slice, setSlice] = useState<Slice>(initial)
  const [loading, setLoading] = useState<HomeWhen | null>(null)
  const [error, setError] = useState(false)
  const cache = useRef<Partial<Record<HomeWhen, Slice>>>({ [initial.when]: initial })
  const now = new Date(nowIso)
  const whens = choices(initial.when, now)
  const current = whens.find((w) => w.id === when) ?? whens[0]

  const choose = async (id: HomeWhen) => {
    if (id === when && !error) return
    setError(false)
    const hit = cache.current[id]
    if (hit) {
      setWhen(id)
      setSlice(hit)
      return
    }
    setLoading(id)
    try {
      const res = await fetch(`/api/v2/home?when=${id}`)
      if (!res.ok) throw new Error(String(res.status))
      const body = (await res.json()) as HomeV2Response
      const next = { picks: body.picks, count: body.count, ongoing: body.ongoing, picksTitle: body.picksTitle }
      cache.current[id] = next
      setWhen(id)
      setSlice(next)
    } catch {
      setError(true)
    } finally {
      setLoading(null)
    }
  }

  const pill = 't-small inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 font-semibold transition-colors min-[400px]:px-3 md:px-4'

  return (
    <>
      <section aria-labelledby="accueil-titre" className="px-4 pt-6 md:pt-12">
        <h1 id="accueil-titre" className="t-display text-ink" aria-live="polite">
          {current.title}
        </h1>
        <p className="t-body mt-2 text-text-secondary">
          {dateLines[when]}
          {slice.count > 0 && ` · ${countLabel(slice.count)} ${current.suffix}`}
        </p>
        {when !== 'night' && slice.count > 0 && (
          <p className="t-small mt-1 text-text-muted">
            {slice.ongoing ? `En plus : ${slice.ongoing.toLocaleString('fr-FR')} expo${slice.ongoing > 1 ? 's' : ''} et saison${slice.ongoing > 1 ? 's' : ''} · ` : ''}Cinéma à part
          </p>
        )}
        <SiteSearch size="lg" className="mt-5 max-w-2xl" id="recherche-accueil" />
        <div role="group" aria-label="Quand ?" className="scrollbar-hide -mx-4 mt-4 flex gap-1 overflow-x-auto px-4 pb-1 md:gap-2">
          {whens.map((w) => (
            <button
              key={w.id}
              type="button"
              aria-pressed={when === w.id}
              onClick={() => choose(w.id)}
              className={cn(pill, when === w.id ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink')}
            >
              {loading === w.id && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {w.label}
            </button>
          ))}
          <Link href="/gratuit" className={cn(pill, 'border-border-strong text-ink hover:border-ink')}>
            Gratuit
          </Link>
          <Link href={`/carte?when=${when === 'night' ? 'tonight' : when === 'evening' ? parisISODate(now) : when}`} className={cn(pill, 'border-border-strong text-ink hover:border-ink')}>
            Près de moi
          </Link>
        </div>
        {error && (
          <p className="t-small mt-2 text-error" role="alert">
            Le chargement a échoué : touche la pastille pour réessayer.
          </p>
        )}
      </section>

      <section aria-labelledby="choix-titre" className="px-4 pt-8">
        <SectionHeader id="choix-titre" title={slice.picksTitle ?? 'Notre choix'} href={current.href} linkLabel={current.more} />
        {slice.picks.length === 0 ? (
          !(failed && when === initial.when) && (
            <p className="t-body mt-4 text-text-secondary">
              {slice.count > 0 ? `Encore ${countLabel(slice.count)} ${current.suffix}.` : `Plus rien n’est annoncé ${current.suffix}.`}{' '}
              <Link href={slice.count > 0 ? current.href : '/agenda?when=tomorrow'} className="font-semibold text-accent underline underline-offset-2">
                {slice.count > 0 ? 'Voir la liste' : 'Regarde demain'}
              </Link>
            </p>
          )
        ) : (
          <ul className={cn('rail scrollbar-hide mt-4 pb-2 md:mx-0 md:grid md:grid-cols-3 md:gap-4 md:overflow-visible md:px-0', loading && 'opacity-60')}>
            {slice.picks.map((e, i) => (
              <li key={e.id} className={cn('w-[78vw] max-w-[340px] md:w-auto md:max-w-none', i >= 3 && 'md:hidden')}>
                <EventCard event={e} variant="poster" now={now} priority={i === 0} className="aspect-[304/310] md:aspect-[13/12]" />
              </li>
            ))}
          </ul>
        )}
        {/* Une question pour qui hésite, après la sélection (ACC-004). */}
        <Link href="/trois-choix" className="mt-6 flex min-h-14 max-w-2xl items-center gap-3 rounded-2xl bg-accent-soft px-4 py-2.5 text-ink transition-colors hover:bg-accent/25">
          <Dices className="h-6 w-6 shrink-0 text-accent" aria-hidden />
          <span className="min-w-0 flex-1 leading-snug">
            <span className="t-body block font-semibold">Trois idées pour ce soir</span>
            <span className="t-small block text-text-secondary">Départ, budget, heure de retour</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-accent" aria-hidden />
        </Link>
      </section>
    </>
  )
}
