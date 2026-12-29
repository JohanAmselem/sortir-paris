import type { Metadata } from 'next'
import { EventRail, SectionHeader } from '@/components/events/blocks'
import { LetterQuestionnaire } from '@/components/letter/letter-questionnaire'
import { bucketNow, diversify, safeQueryEvents } from '@/lib/events/query'
import { knownVenues } from '@/lib/letter/lists'
import { cleanFrequency } from '@/lib/letter/frequency'
import { nextIssue } from '@/lib/letter/schedule'
import { flagOn } from '@/lib/letter/store'
import { arrives } from '@/lib/letter/words'

export const metadata: Metadata = {
  title: 'La lettre Paname : tes sorties à Paris, au rythme que tu choisis',
  description: 'Dis ce que tu aimes, tes lieux et tes artistes, et reçois tes sorties à Paris chaque semaine, toutes les deux semaines ou une fois par mois. Gratuit.',
  alternates: { canonical: '/newsletter' },
}

const FAILED: Record<string, string> = {
  invalide: 'Ce lien de confirmation n’est plus valable. Si tu n’es pas encore inscrit, recommence ci-dessous.',
  erreur: 'La confirmation n’a pas abouti. Réessaie dans un instant.',
}
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function NewsletterPage({ searchParams }: { searchParams: Promise<{ confirmation?: string | string[]; rythme?: string | string[] }> }) {
  const sp = await searchParams
  const confirmation = one(sp.confirmation)
  if (confirmation === 'ok') return <Confirmed rhythm={one(sp.rythme)} />
  const failed = confirmation && Object.hasOwn(FAILED, confirmation) ? FAILED[confirmation] : null

  return (
    <section className="mx-auto max-w-2xl px-4 pb-16 pt-6 sm:pt-10">
      {failed && (
        <p role="status" className="t-body mb-6 rounded-xl bg-neon-soft p-4 font-semibold text-ink">
          {failed}
        </p>
      )}
      <LetterQuestionnaire known={await knownVenues()} />
    </section>
  )
}

/** Le lien reçu par e-mail ramène ici : inscription confirmée, avec le jour de la première lettre. */
async function Confirmed({ rhythm }: { rhythm: string | undefined }) {
  const now = bucketNow()
  const [on, preview] = await Promise.all([
    flagOn('letter').catch(() => false),
    safeQueryEvents({ when: 'week', withImage: true, oneOffOnly: true, excludeCategories: ['cinema'], limit: 24 }),
  ])
  return (
    <div className="px-4 pb-16 pt-8 sm:pt-12">
      <section className="mx-auto max-w-2xl">
        <h1 className="t-display text-ink">La lettre Paname</h1>
        <p role="status" className="t-body mt-6 rounded-xl bg-accent-soft p-4 font-semibold text-accent">
          C’est confirmé, bienvenue ! {arrives('première', on ? nextIssue(new Date(), cleanFrequency(rhythm)) : null)}
        </p>
      </section>
      {!preview.error && preview.events.length > 0 && (
        <section aria-labelledby="preview-title" className="pt-16">
          <SectionHeader id="preview-title" title="Cette semaine à Paris" />
          <EventRail events={diversify(preview.events, 8)} now={now} className="mt-5" />
        </section>
      )}
    </div>
  )
}
