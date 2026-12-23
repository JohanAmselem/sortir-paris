import type { Metadata } from 'next'
import { DataUnavailable, EmptyState } from '@/components/events/blocks'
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
const INTENTS = ['gouts', 'moins', 'pause', 'stop'] as const

export default async function ManageLetterPage({ searchParams }: Props) {
  const sp = await searchParams
  const token = typeof sp.token === 'string' ? sp.token.slice(0, 100) : ''
  const intent = INTENTS.find((i) => i === sp.action) ?? 'gouts'
  let sub: Subscriber | null = null
  let failed = false
  try {
    sub = await findByManageToken(token)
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
          <ManageLetter token={token} initialStatus={statusOf(sub)} initialTastes={subscriberTastes(sub)} intent={intent} />
        ) : (
          <EmptyState title="Ce lien n’est plus valable" actions={[{ href: '/newsletter', label: 'M’inscrire à la lettre' }]}>
            Ouvre celui de ta dernière lettre.
          </EmptyState>
        )}
      </div>
    </div>
  )
}
