import type { Metadata } from 'next'
import Link from 'next/link'
import { requireUser } from '@/lib/member/api'
import { asLetterFollow, type LetterFollow } from '@/lib/letter/followed'
import { knownVenues } from '@/lib/letter/lists'
import { memberLetter } from '@/lib/letter/store'
import { listFollows } from '@/lib/member/follows'
import { MemberTastesForm } from '@/components/letter/tastes-form'
import { DataUnavailable } from '@/components/events/blocks'
import { CalendarLink } from '@/components/account/calendar-link'
import type { LetterResponse } from '@/lib/api-v2/contract'
import { BackLink } from '../_components/back-link'
import { LogoutButton } from '../_components/logout-button'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Mes goûts et ma lettre',
  robots: { index: false, follow: false },
}

export default async function ParametresPage() {
  const user = await requireUser('/compte/parametres')
  // Une lecture ratée ne montre pas un formulaire vide : il écraserait les goûts enregistrés.
  let initial: { letter: LetterResponse; follows: LetterFollow[]; known: LetterFollow[] } | null = null
  try {
    const [letter, follows, known] = await Promise.all([memberLetter(user), listFollows(user.id), knownVenues()])
    initial = { letter, follows: follows.map(asLetterFollow), known }
  } catch (err) {
    console.error('[parametres]', err)
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-16 pt-6">
      <BackLink />
      <h1 className="t-display mt-2 text-ink">Mes goûts</h1>
      <p className="t-body mt-1 text-text-secondary">Ils choisissent les sorties de « Pour toi » et de ta lettre.</p>

      <div className="mt-8">
        {initial ? <MemberTastesForm {...initial} /> : <DataUnavailable />}
      </div>

      <section aria-labelledby="agenda-title" className="mt-14 border-t border-border pt-8">
        <h2 id="agenda-title" className="t-title1 text-ink">
          Mes sorties dans mon agenda
        </h2>
        <CalendarLink className="mt-3" />
      </section>

      <section aria-labelledby="account-title" className="mt-14 border-t border-border pt-8">
        <h2 id="account-title" className="t-title1 text-ink">
          Compte
        </h2>
        <p className="t-body mt-2 text-text-secondary">
          Connecté avec {user.email}. Pour supprimer ton compte et tes données, c’est{' '}
          <Link href="/suppression-compte" className="font-semibold text-accent underline underline-offset-2">
            ici
          </Link>
          .
        </p>
        <div className="mt-5">
          <LogoutButton />
        </div>
      </section>
    </div>
  )
}
