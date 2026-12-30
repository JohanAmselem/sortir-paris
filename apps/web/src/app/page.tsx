import Link from 'next/link'
import { BellRing, ChevronRight } from 'lucide-react'
import { ForYou } from '@/components/home/for-you'
import { getDeadlines } from '@/lib/deadlines'
import { DayGuard } from '@/components/home/day-guard'
import { HomeTop } from '@/components/home/home-top'
import { VerifiedTonight } from '@/components/home/verified-tonight'
import { JunoPoster, JunoTop } from '@/components/juno/juno-ad'
import { LetterInvite } from '@/components/letter/letter-invite'
import { DataUnavailable, EventList, EventRail, SectionHeader } from '@/components/events/blocks'
import { EventImage } from '@/components/ui/event-image'
import { bookEarly, getHomeV2 } from '@/lib/home-v2'
import { DAY_ATTRIBUTE } from '@/lib/home-day'
import { homeDay } from '@/lib/home-freshness'
import { adOfDay, nextAd } from '@/lib/juno'
import { junoOn } from '@/lib/juno-server'
import { agendaHref } from '@/lib/agenda-view'
import { verifiedTonight } from '@/lib/verified-tonight-server'
import { getWindow, isDeepNight, parisParts } from '@/lib/paris-time'
import { safeJsonLd } from '@/lib/json-ld'
import { SITE_URL } from '@/lib/site'
import type { DeadlinesResponse, EnvieTile, HomeV2Response, HomeWhen } from '@/lib/api-v2/contract'

// Anonyme, le même pour tout le monde : statique, régénéré toutes les 5 minutes.
export const revalidate = 300

export const metadata = {
  title: { absolute: 'Paname Club · Que faire à Paris ce soir, ce week-end ou plus tard ?' },
  description:
    'Concerts, expos, théâtre, sorties gratuites : notre choix pour ce soir à Paris, les grosses dates des mois à venir et tout l’agenda, jour par jour.',
  alternates: { canonical: '/' },
}

const fmtDay = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long' })
const fmtWeekday = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric' })
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** « Lundi 23 novembre », « Mardi 24 novembre », « Du vendredi 27 au dimanche 29 novembre ». */
function dateLines(now: Date): Record<HomeWhen, string> {
  const tonight = getWindow('tonight', now)
  const tomorrow = getWindow('tomorrow', now)
  const weekend = getWindow('weekend', now)
  const lastDay = new Date(weekend.end.getTime() - 6 * 3600_000)
  const evening = getWindow('evening', now)
  // « Nuit du lundi 28 au mardi 29 décembre »
  const eve = new Date(now.getTime() - 6 * 3600_000)
  const oneMonth = parisParts(eve).month === parisParts(now).month
  const sameMonth = parisParts(weekend.start).month === parisParts(lastDay).month
  return {
    tonight: cap(fmtDay.format(tonight.start)),
    evening: cap(fmtDay.format(evening.start)),
    night: `Nuit du ${(oneMonth ? fmtWeekday : fmtDay).format(eve)} au ${fmtDay.format(now)}`,
    tomorrow: cap(fmtDay.format(tomorrow.start)),
    weekend: `Du ${(sameMonth ? fmtWeekday : fmtDay).format(weekend.start)} au ${fmtDay.format(lastDay)}`,
  }
}

/** Une envie mène à sa page : la catégorie indexable quand il y en a une, sinon l'Agenda filtré. */
function envieHref(t: EnvieTile): string {
  if (t.slug === 'gratuit') return '/gratuit'
  const p = new URLSearchParams(t.params)
  const cat = p.get('cat')
  if (cat && !cat.includes(',') && [...p.keys()].length === 1) return `/categories/${cat}`
  return agendaHref(p)
}

const EMPTY: HomeV2Response = {
  generatedAt: '',
  when: 'tonight',
  whenLabel: 'Ce soir',
  count: 0,
  picks: [],
  envies: [],
  weekend: [],
  bigDates: [],
  expos: [],
}

export default async function HomePage() {
  let home = EMPTY
  let failed = false
  try {
    // De minuit à 4 h : ce qui est encore ouvert ; si rien ne l'est, le soir qui vient (SOR-002).
    const night = isDeepNight()
    home = await getHomeV2(night ? 'night' : 'tonight')
    if (night && home.count === 0) home = await getHomeV2('evening')
  } catch (err) {
    console.error('[accueil]', err)
    // Hors construction du site : l'erreur remonte, et la dernière bonne page reste servie.
    if (process.env.NEXT_PHASE !== 'phase-production-build') throw err
    failed = true
  }
  const deadlines: DeadlinesResponse = await getDeadlines().catch(() => ({ ending: [], toBook: [] }))
  // Un seul bloc pour ce qui se réserve à l'avance (ACC-004) : les billetteries qui ouvrent et les grosses dates.
  const early = bookEarly(deadlines.toBook.map((d) => d.event), home.bigDates)
  const now = home.generatedAt ? new Date(home.generatedAt) : new Date()
  const day = homeDay(new Date())
  const ad = adOfDay(new Date())
  const [verified, juno] = await Promise.all([verifiedTonight().catch(() => []), junoOn()])

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Paname Club',
    url: SITE_URL,
    inLanguage: 'fr-FR',
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${SITE_URL}/agenda?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  }

  return (
    <div className="pb-6" {...{ [DAY_ATTRIBUTE]: day }}>
      <DayGuard day={day} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />

      {juno && <JunoTop ad={ad} />}
      <HomeTop key={day} initial={{ when: home.when, picks: home.picks, count: home.count, ongoing: home.ongoing, picksTitle: home.picksTitle }} dateLines={dateLines(now)} nowIso={now.toISOString()} failed={failed} />
      {failed && <DataUnavailable className="mx-4 mt-6" />}
      <VerifiedTonight list={verified} now={now} />

      <LetterInvite />

      <ForYou />

      {home.envies.length > 0 && (
        <section aria-labelledby="envies-titre" className="px-4 pt-10">
          <SectionHeader id="envies-titre" title="Par envie" />
          <ul className="mt-4 grid grid-cols-3 gap-2 md:grid-cols-6 md:gap-3">
            {home.envies.map((t) => (
              <li key={t.slug}>
                <Link href={envieHref(t)} className="group relative block h-24 overflow-hidden rounded-xl bg-surface md:h-32">
                  <EventImage src={t.imageUrl} alt="" bare sizes="(max-width: 768px) 33vw, 200px" className="transition-transform duration-500 group-hover:scale-[1.05]" />
                  <span className="absolute inset-0 bg-linear-to-b from-surface-dark/10 to-surface-dark/75" aria-hidden />
                  <span className="t-small absolute inset-x-2.5 bottom-2 font-bold leading-tight text-ink">{t.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {home.weekend.length > 0 && (
        <section aria-labelledby="weekend-titre" className="px-4 pt-10">
          <SectionHeader id="weekend-titre" title="Ce week-end" href="/ce-week-end" linkLabel="Tout le week-end" />
          <EventRail events={home.weekend.slice(0, 8)} now={now} className="mt-4" />
        </section>
      )}

      {deadlines.ending.length > 0 && (
        <section aria-labelledby="fini-titre" className="px-4 pt-10">
          <SectionHeader id="fini-titre" title="Bientôt fini" href="/agenda?affiche=1" />
          <EventList events={deadlines.ending.slice(0, 4)} now={now} className="mt-2 md:grid md:grid-cols-2 md:gap-x-8 md:divide-y-0" />
        </section>
      )}

      {early.length > 0 && (
        <section aria-labelledby="reserver-titre" className="px-4 pt-10">
          <SectionHeader id="reserver-titre" title="À réserver tôt" href="/agenda" linkLabel="Agenda" />
          <EventRail events={early} now={now} dateBox className="mt-4" />
        </section>
      )}

      <Link href="/alertes-concerts" className="mx-4 mt-10 flex min-h-16 items-center gap-3 rounded-2xl border border-border bg-surface px-5 py-3 transition-colors hover:border-border-strong">
        <BellRing className="h-5 w-5 shrink-0 text-accent" aria-hidden />
        <span className="t-body min-w-0 flex-1 font-semibold leading-snug text-ink">Sois prévenu quand tes artistes passent à Paris</span>
        <ChevronRight className="h-5 w-5 shrink-0 text-text-muted" aria-hidden />
      </Link>

      {juno && <JunoPoster place="accueil" ad={nextAd(ad)} />}
    </div>
  )
}
