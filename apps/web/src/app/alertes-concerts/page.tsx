import type { Metadata } from 'next'
import Link from 'next/link'
import { BellRing, CalendarCheck, Ticket } from 'lucide-react'
import { ArtistAlertSearch } from '@/components/follow/artist-alert-search'
import { TrackOnMount } from '@/components/ui/track-on-mount'
import { ALERTS_FAQ, ALERTS_LANDING_PATH, faqJsonLd } from '@/lib/alerts-landing'
import { safeJsonLd } from '@/lib/json-ld'

// Static: identical for everyone (the demo talks to cached APIs from the browser).
export const dynamic = 'force-static'

const TITLE = 'Alertes concerts à Paris : sois prévenu quand tes artistes passent'
const DESCRIPTION =
  'Gratuit : suis tes artistes et reçois une alerte dès qu’ils annoncent une date à Paris ou en petite couronne, quand la billetterie ouvre et la veille du concert.'

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: ALERTS_LANDING_PATH },
  openGraph: { title: 'Alertes concerts · Paname Club', description: DESCRIPTION, url: ALERTS_LANDING_PATH, type: 'website' },
}

const STEPS = [
  { icon: BellRing, title: 'Nouvelle date', text: 'Dès que ton artiste annonce un concert à Paris ou en petite couronne.' },
  { icon: Ticket, title: 'Billetterie', text: 'Quand les places vont être mises en vente.' },
  { icon: CalendarCheck, title: 'La veille', text: 'Un rappel avec l’heure et la salle.' },
]

export default function AlertesConcertsPage() {
  return (
    <div className="px-4 pb-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd()) }} />
      <TrackOnMount event="alerts_landing_view" />

      {/* Hero + live demo */}
      <section aria-labelledby="hero-title" className="grid gap-8 pt-8 sm:pt-12 lg:grid-cols-[1.1fr_1fr] lg:items-start lg:gap-12">
        <div>
          <h1 id="hero-title" className="t-display text-ink">
            Sois prévenu quand tes artistes passent à Paris
          </h1>
          <p className="t-body mt-3 max-w-xl text-text-secondary">
            Suis tes artistes, on surveille les dates pour toi. Gratuit, par e-mail ou notification.
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-paper-deep p-4 sm:p-6">
          <ArtistAlertSearch source="landing" />
          <p className="t-small mt-4 text-text-secondary">
            Déjà membre ?{' '}
            <Link href="/compte/artistes" className="font-semibold text-accent underline underline-offset-2">
              Gère tes artistes
            </Link>
          </p>
        </div>
      </section>

      <ol aria-label="Comment ça marche" className="mt-10 grid gap-5 md:grid-cols-3">
        {STEPS.map((s) => {
          const Icon = s.icon
          return (
            <li key={s.title} className="flex gap-3.5">
              <Icon className="mt-0.5 h-6 w-6 shrink-0 text-accent" aria-hidden />
              <div>
                <h2 className="t-body font-bold text-ink">{s.title}</h2>
                <p className="t-small mt-0.5 text-text-secondary">{s.text}</p>
              </div>
            </li>
          )
        })}
      </ol>

      {/* FAQ */}
      <section aria-labelledby="faq-title" className="mx-auto max-w-3xl pt-12">
        <h2 id="faq-title" className="t-title2 text-ink">
          Questions fréquentes
        </h2>
        <div className="mt-6 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
          {ALERTS_FAQ.map((f) => (
            <details key={f.q} className="group">
              <summary className="t-body flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-semibold text-ink hover:bg-surface-hover [&::-webkit-details-marker]:hidden">
                {f.q}
                <span aria-hidden className="t-title3 text-text-muted transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="t-body px-5 pb-5 leading-relaxed text-text-secondary">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

    </div>
  )
}
