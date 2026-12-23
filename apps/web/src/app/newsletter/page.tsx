import type { Metadata } from 'next'
import { EventRail, SectionHeader } from '@/components/events/blocks'
import { LetterSignup } from '@/components/letter/letter-signup'
import { bucketNow, diversify, safeQueryEvents } from '@/lib/events/query'

export const revalidate = 3600

export const metadata: Metadata = {
  title: 'La lettre Paname : tes sorties à Paris, chaque jeudi',
  description: 'Dis ce que tu aimes et reçois chaque jeudi tes sorties à Paris : la semaine, les semaines à venir et les grandes dates à réserver tôt. Gratuit.',
  alternates: { canonical: '/newsletter' },
}

const CONFIRMATION: Record<string, { ok: boolean; text: string }> = {
  ok: { ok: true, text: 'C’est confirmé, bienvenue ! Ta première lettre arrive jeudi.' },
  invalide: { ok: false, text: 'Ce lien de confirmation n’est plus valable. Si tu n’es pas encore inscrit, recommence ci-dessous.' },
  erreur: { ok: false, text: 'La confirmation n’a pas abouti. Réessaie dans un instant.' },
}

export default async function NewsletterPage({ searchParams }: { searchParams: Promise<{ confirmation?: string | string[] }> }) {
  const sp = await searchParams
  const key = Array.isArray(sp.confirmation) ? sp.confirmation[0] : sp.confirmation
  const confirmation = key ? CONFIRMATION[key] : undefined
  const now = bucketNow()
  const preview = await safeQueryEvents({ when: 'week', withImage: true, oneOffOnly: true, excludeCategories: ['cinema'], limit: 24 })

  return (
    <div className="px-4 pb-16 pt-8 sm:pt-12">
      <section className="mx-auto max-w-2xl">
        <h1 className="t-display text-ink">La lettre Paname</h1>
        <p className="t-body mt-3 text-text-secondary">
          Dis ce que tu aimes. Chaque jeudi, tu reçois tes sorties de la semaine, celles des semaines à venir et les grandes dates à réserver tôt.
        </p>
        {confirmation && (
          <p role="status" className={`t-body mt-6 rounded-xl p-4 font-semibold ${confirmation.ok ? 'bg-accent-soft text-accent' : 'bg-neon-soft text-ink'}`}>
            {confirmation.text}
          </p>
        )}
        {!confirmation?.ok && <LetterSignup source="page" className="mt-8" />}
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
