import type { Metadata } from 'next'
import { DataUnavailable, EmptyState } from '@/components/events/blocks'
import type { LetterFollow } from '@/lib/letter/followed'
import { followsOf } from '@/lib/letter/follows'
import { knownVenues } from '@/lib/letter/lists'
import { cleanFrequency } from '@/lib/letter/frequency'
import { findByManageToken, statusOf, subscriberTastes, type Subscriber } from '@/lib/letter/store'
import { ManageLetter } from './manage-letter'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Régler ma lettre',
  robots: { index: false, follow: false },
  // Le lien contient la clé de l'abonné : il ne part dans aucun en-tête Referer.
  referrer: 'no-referrer',
}

type Props = { searchParams: Promise<{ token?: string | string[]; action?: string | string[] }> }
const INTENTS = ['gouts', 'moins', 'rythme', 'suivis', 'pause', 'stop'] as const

export default async function ManageLetterPage({ searchParams }: Props) {
  const sp = await searchParams
  const token = typeof sp.token === 'string' ? sp.token.slice(0, 100) : ''
  const intent = INTENTS.find((i) => i === sp.action) ?? 'gouts'
  let sub: Subscriber | null = null
  let follows: LetterFollow[] = []
  let known: LetterFollow[] = []
  let failed = false
  try {
    sub = await findByManageToken(token)
    if (sub) [follows, known] = await Promise.all([followsOf([sub]).then((m) => m.get(sub!.id) ?? []), knownVenues()])
  } catch (err) {
    console.error('[newsletter/gerer]', err)
    failed = true
  }
  return (
    <div className="mx-auto max-w-2xl px-4 pb-16 pt-8 md:pt-12">
      <h1 className="t-display text-ink">Ma lettre</h1>
      <div className="mt-6">
        {failed ? (
          <DataUnavailable />
        ) : sub ? (
          <ManageLetter
            token={token}
            initial={{ status: statusOf(sub), tastes: subscriberTastes(sub), frequency: cleanFrequency(sub.frequency), follows }}
            known={known}
            intent={intent}
          />
        ) : (
          <EmptyState title="Ce lien n’est plus valable" actions={[{ href: '/newsletter', label: 'M’inscrire à la lettre' }]}>
            Ouvre celui de ta dernière lettre.
          </EmptyState>
        )}
      </div>
    </div>
  )
}
