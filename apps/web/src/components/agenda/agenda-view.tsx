import Link from 'next/link'
import { cache } from 'react'
import { ChevronDown, MapPin, Mic2, X } from 'lucide-react'
import { AgendaFilters } from './agenda-filters'
import { HScroll } from './hscroll'
import { DayList } from '@/components/events/day-list'
import { EmptyState, EventList } from '@/components/events/blocks'
import { EmptySearchCounter } from '@/components/layout/page-counter'
import { FollowButton } from '@/components/follow/follow-button'
import { SaveSearchButton } from '@/components/follow/save-search-button'
import { SiteSearch } from '@/components/search/site-search'
import { getAgenda, agendaQuery } from '@/lib/agenda'
import { getDayCounts } from '@/lib/events/calendar'
import { JunoTop } from '@/components/juno/juno-ad'
import { adOfDay, nextAd } from '@/lib/juno'
import { junoOn } from '@/lib/juno-server'
import { bucketNow } from '@/lib/events/query'
import { isLongRun, resolveWindow } from '@/lib/paris-time'
import {
  agendaHref,
  agendaState,
  countLabel,
  dayLinks,
  isDayKey,
  monthLinks,
  monthOf,
  understoodChips,
  withParam,
  withoutCinema,
} from '@/lib/agenda-view'
import { foldText } from '@/lib/events/fold'
import { isNamed } from '@/lib/search-suggestions'
import { searchToSave } from '@/lib/saved-search'
import type { AgendaResponse } from '@/lib/api-v2/contract'
import { cn } from '@/lib/utils'

export type SearchParams = Record<string, string | string[] | undefined>

/** Lignes montrées quand tout ce qui répond est déjà en cours, avant « Tout voir ». */
const ONGOING_OPEN = 5

/** Pagination et traces des anciennes pages : jamais repris. */
const IGNORED = new Set(['cursor', 'offset', 'limit', 'page'])

/** Paramètres de l'URL + ceux que la page impose (`/agenda/2027-03/concerts`, `/gratuit`…). */
export function mergeParams(sp: SearchParams, fixed: Record<string, string> = {}): URLSearchParams {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(sp)) {
    const value = Array.isArray(v) ? v[0] : v
    if (value != null && value !== '' && !IGNORED.has(k)) p.set(k, value)
  }
  for (const [k, v] of Object.entries(fixed)) p.set(k, v)
  return p
}

/** Une seule lecture de l'Agenda par requête (métadonnées + page). */
export const loadAgenda = cache(async (qs: string): Promise<AgendaResponse> => getAgenda(new URLSearchParams(qs), { explain: true }))

/** Les compteurs par jour du mois regardé (aussi quand un jour est choisi). */
const loadDays = cache(async (qs: string, month: string) => {
  try {
    return await getDayCounts(agendaQuery(new URLSearchParams(qs)), month)
  } catch {
    return []
  }
})

interface AgendaViewProps {
  params: URLSearchParams
  title: string
  intro?: React.ReactNode
  /** Mois et jours : sur l'Agenda et les pages qui couvrent tout le futur. */
  showCalendar?: boolean
  showSearch?: boolean
  groupBy?: 'day' | 'slot'
  emptyActions?: Array<{ href: string; label: string }>
  /** Ce soir et Agenda : une pub pour Juno en haut et une dans la liste, jamais dans une recherche (PUB-001, PUB-002). */
  juno?: boolean
  children?: React.ReactNode
}

/**
 * L'Agenda : recherche, une ligne « Quand · Quoi · Filtres », ce qu'on a compris
 * du texte, les expos en cours repliées, puis la liste groupée par jour.
 * Réutilisé par /ce-soir, /ce-week-end, /gratuit, /categories et /paris.
 */
export async function AgendaView({
  params,
  title,
  intro,
  showCalendar = true,
  showSearch = true,
  groupBy = 'day',
  emptyActions,
  juno = false,
  children,
}: AgendaViewProps) {
  const now = bucketNow()
  const affiche = params.get('affiche') === '1'
  // Le cinéma est à part : `asked` est ce qu'on lit, `params` ce que la personne a choisi.
  const asked = withoutCinema(params)
  const cinemaApart = asked !== params
  const rawQ = params.get('q')?.trim() ?? ''
  const [agenda, withAd] = await Promise.all([loadAgenda(asked.toString()), juno && !rawQ ? junoOn() : false])
  const ad = withAd ? adOfDay(now) : null
  const u = agenda.understood
  const state = agendaState(params, u)
  const month = monthOf(u.when)
  const dayCounts = month ? (agenda.days ?? (isDayKey(u.when) ? await loadDays(asked.toString(), month) : [])) : []
  const window = resolveWindow(u.when, now)
  // La ligne de filtres montre déjà le jour et la catégorie choisis : les étiquettes ne servent qu'à la recherche.
  const chips = rawQ ? understoodChips(u, state, rawQ) : understoodChips(u, state).filter((c) => !['when', 'free', 'max', 'zone', 'arr'].includes(c.key) && !/^(cat|mood)-/.test(c.key))
  const text = u.text ? foldText(u.text) : ''
  const named = Boolean(text) && ([...(agenda.artists ?? []), ...(agenda.venues ?? [])].some((x) => isNamed(x.name, text)))
  const ongoingTotal = agenda.ongoingTotal ?? agenda.ongoing?.length ?? 0
  // Le soir du concert, la sortie est « en cours » : on la montre, au lieu de dire « 0 sortie ».
  const onlyOngoing = agenda.events.length === 0 && (agenda.total ?? 0) === 0 && ongoingTotal > 0
  const total = onlyOngoing ? ongoingTotal : (agenda.total ?? agenda.events.length)
  const ongoing = onlyOngoing ? (agenda.ongoing ?? []).slice(0, ONGOING_OPEN) : (agenda.ongoing ?? [])
  const listed = u.corrected ? withParam(asked, 'q', u.corrected.q) : asked
  const months = showCalendar ? monthLinks(agenda.months ?? [], state) : []
  const days = showCalendar && month ? dayLinks(month, dayCounts, state, now) : []

  const toSave = searchToSave(params)

  const people =
    (agenda.artists?.length || agenda.venues?.length) ? (
          <section aria-label="Artistes et lieux" className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[repeat(2,minmax(0,1fr))]">
            {agenda.artists?.map((a) => (
              <div key={a.key} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
                  <Mic2 className="h-5 w-5" aria-hidden />
                </span>
                <Link href={`/agenda?q=${encodeURIComponent(a.name)}`} className="min-w-0 flex-1">
                  <span className="t-body block truncate font-bold text-ink">{a.name}</span>
                  <span className="t-small block text-text-muted">
                    {a.dates} date{a.dates > 1 ? 's' : ''} à Paris
                  </span>
                </Link>
                <FollowButton compact target={{ kind: 'artist', term: a.key, label: a.name }} label={`Suivre ${a.name}`} />
              </div>
            ))}
            {agenda.venues?.map((v) => (
              <Link key={v.slug} href={`/lieux/${v.slug}`} className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3 hover:border-border-strong">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-hover text-text-secondary">
                  <MapPin className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="t-body block truncate font-bold text-ink">{v.name}</span>
                  <span className="t-small block text-text-muted">{v.area ? `Lieu · ${v.area}` : 'Lieu'} · tout le programme</span>
                </span>
              </Link>
            ))}
          </section>
        ) : null

  return (
    <div className="px-4">
      {ad && <JunoTop ad={ad} className="-mx-4" />}
      <header className="pt-4 md:pt-10">
        <h1 className="t-display text-ink">{title}</h1>
        {intro && <div className="t-body mt-2 hidden max-w-2xl text-text-secondary sm:block">{intro}</div>}
      </header>

      {showSearch && <SiteSearch initial={rawQ} size="lg" className="mt-3 max-w-2xl md:mt-5" id="recherche-agenda" />}

      {chips.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="t-small text-text-muted">{rawQ ? 'On a compris :' : 'Filtres :'}</span>
          {chips.map((c) => (
            <Link
              key={c.key}
              href={c.href}
              rel="nofollow"
              prefetch={false}
              className="t-small inline-flex h-11 items-center gap-1.5 rounded-full bg-accent-soft pl-3.5 pr-3 font-semibold text-accent hover:bg-accent/25"
            >
              {c.label}
              <X className="h-4 w-4" aria-hidden />
              <span className="sr-only">(retirer)</span>
            </Link>
          ))}
        </div>
      )}

      {(u.corrected || u.ignored?.length || u.weekByDefault) && (
        <div className="t-small mt-3 max-w-2xl space-y-1 text-text-secondary" role="status">
          {u.corrected && (
            <p>
              Résultats pour «&nbsp;{u.corrected.to}&nbsp;».{' '}
              <Link href={`/agenda?${withParam(withParam(params, 'q', rawQ), 'raw', '1')}`} rel="nofollow" prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
                Garder «&nbsp;{u.corrected.from}&nbsp;»
              </Link>
            </p>
          )}
          {u.ignored?.map((i) => (
            <p key={i.text}>
              Pas pris en compte : <strong className="font-bold text-ink">«&nbsp;{i.text}&nbsp;»</strong>. {i.hint}
            </p>
          ))}
          {u.weekByDefault && <p>Pas de jour indiqué : on montre les 7 prochains jours.</p>}
        </div>
      )}

      <div className="mt-4">
        <AgendaFilters state={state} whenLabel={u.whenLabel} months={months} />
      </div>

      {days.length > 0 && month && (
        <nav aria-label="Choisir un jour" className="mt-3">
          <HScroll label="Jours" className="gap-1">
            <li className="shrink-0">
              <Link
                href={agendaHref(withParam(state, 'when', month))}
                aria-current={u.when === month ? 'page' : undefined}
                className={cn(
                  't-small flex h-16 items-center rounded-xl px-3 font-semibold',
                  u.when === month ? 'bg-accent-soft text-accent' : 'text-text-secondary hover:bg-surface-hover'
                )}
              >
                Tout le mois
              </Link>
            </li>
            {days.map((d) => (
              <li key={d.key} className="shrink-0">
                <Link
                  href={d.href}
                  rel="nofollow"
                  prefetch={false}
                  aria-current={d.active ? 'page' : undefined}
                  className={cn(
                    'flex h-16 w-12 flex-col items-center justify-center rounded-xl transition-colors',
                    d.active ? 'bg-accent-soft text-accent' : d.n ? 'text-ink hover:bg-surface-hover' : 'text-text-faint hover:bg-surface-hover'
                  )}
                >
                  <span className={cn('t-micro', !d.active && 'text-text-muted')}>{d.weekday.replace('.', '')}</span>{' '}
                  <span className="t-title3">{d.day}</span>
                  {/* Le nom lu commence par ce qui est écrit : « sam 2 », puis le jour en entier. */}
                  <span className="sr-only">, {d.long} : {countLabel(d.n)}</span>
                  <span className={cn('mt-0.5 h-1 w-1 rounded-full', d.n ? 'bg-accent' : 'bg-transparent')} aria-hidden />
                </Link>
              </li>
            ))}
          </HScroll>
        </nav>
      )}

      {children}

      {named && people}

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-5">
        <p className="t-small py-2 text-text-secondary">
        <strong className="font-bold text-ink">{countLabel(total, u.categories)}</strong>
        {u.whenLabel ? ` · ${u.whenLabel.charAt(0).toLowerCase()}${u.whenLabel.slice(1)}` : u.weekByDefault ? ' · 7 prochains jours' : onlyOngoing ? ' en ce moment' : ' à venir'}
        {cinemaApart && (
          <>
            {' · '}
            <Link href={agendaHref(withParam(state, 'cat', 'cinema'))} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
              Voir le cinéma
            </Link>
          </>
        )}
      </p>
      {toSave && <SaveSearchButton key={`alerte-${toSave.params}`} params={toSave.params} label={toSave.label} />}
      </div>

      {affiche && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="t-small text-text-muted">Déjà en cours, ce qui finit bientôt d’abord :</span>
          <Link
            href={agendaHref(withParam(state, 'affiche', null))}
            className="t-small inline-flex h-11 items-center gap-1.5 rounded-full bg-accent-soft pl-3.5 pr-3 font-semibold text-accent hover:bg-accent/25"
          >
            Expos et saisons
            <X className="h-4 w-4" aria-hidden />
            <span className="sr-only">(revenir à l’agenda par date)</span>
          </Link>
        </div>
      )}

      {ongoing.length > 0 && (
        <details key={state.toString()} open={onlyOngoing} className="group border-t border-border">
          <summary className="t-body flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 font-semibold text-ink [&::-webkit-details-marker]:hidden">
            <span>
              {onlyOngoing ? 'En ce moment' : 'Expos et saisons'}{' '}
              <span className="font-normal text-text-muted">
                · {ongoingTotal.toLocaleString('fr-FR')}
                {onlyOngoing ? '' : ' en cours'}
              </span>
            </span>
            <ChevronDown className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <EventList events={ongoing} now={now} className="border-t border-border lg:grid lg:grid-cols-2 lg:gap-x-10 lg:divide-y-0" />
          {ongoingTotal > ongoing.length && (
            <Link
              href={agendaHref(withParam(state, 'affiche', '1'))}
              className="t-small flex min-h-12 items-center justify-center gap-1 border-t border-border font-semibold text-accent hover:text-accent-hover"
            >
              Tout voir · {ongoingTotal} en cours
            </Link>
          )}
        </details>
      )}

      {agenda.empty && <EmptySearchCounter key={state.toString()} />}
      {onlyOngoing ? null : agenda.events.length === 0 ? (
        <EmptyState
          className="mt-6"
          title={agenda.empty?.title ?? 'Rien pour ces critères'}
          choices={agenda.empty?.alternatives.map((a) => ({ href: agendaHref(new URLSearchParams(a.params)), label: a.label, note: countLabel(a.n), change: a.change }))}
          actions={
            agenda.empty?.alternatives.length ? undefined : emptyActions ?? [
              ...(chips.length ? [{ href: '/agenda', label: 'Tout l’agenda' }] : []),
              { href: '/ce-week-end', label: 'Ce week-end' },
            ]
          }
        >
          {agenda.empty?.closest ? (
            <p>
              Tu cherches{' '}
              <Link href={`/agenda?q=${encodeURIComponent(agenda.empty.closest)}`} className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
                {agenda.empty.closest}
              </Link>
              &nbsp;?
            </p>
          ) : agenda.empty?.alternatives.length ? 'Change un seul critère :' : rawQ ? 'Essaie un mot plus simple, un autre mois, ou retire un filtre.' : 'Essaie un autre mois ou retire un filtre.'}
        </EmptyState>
      ) : (
        <DayList
          key={state.toString()}
          className="mt-2"
          // Une série commencée depuis la mise en cache est déjà dans « Déjà en cours », juste au-dessus.
          initial={agenda.ongoing?.length ? agenda.events.filter((e) => !(isLongRun(e) && new Date(e.startDate) < now)) : agenda.events}
          nextCursor={agenda.nextCursor}
          nextOffset={agenda.nextOffset}
          params={listed.toString()}
          nowIso={now.toISOString()}
          fromIso={affiche ? (window && window.start > now ? window.start : now).toISOString() : window && window.start > now ? window.start.toISOString() : null}
          groupBy={groupBy}
          dayCounts={Object.fromEntries(dayCounts.map((d) => [d.key, d.n]))}
          categories={u.categories}
          juno={ad && nextAd(ad)}
        />
      )}

      {!named && people}
    </div>
  )
}
