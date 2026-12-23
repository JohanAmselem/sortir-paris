import type { Metadata } from 'next'
import { DataUnavailable, EmptyState } from '@/components/events/blocks'
import { requireUser } from '@/lib/member/api'
import { getAttendingEvents, getSavedEvents } from '@/lib/member/member'
import { mergeOutings } from '@/lib/outings'
import { PollPicker } from './poll-picker'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Proposer plusieurs sorties', robots: { index: false, follow: false } }

/** Choisir 2 ou 3 de ses sorties gardées, puis les proposer dans un seul lien. */
export default async function NewPollPage() {
  const user = await requireUser('/on-y-va/nouveau')
  const lists = await Promise.all([getSavedEvents(user.id), getAttendingEvents(user.id)]).catch((err) => {
    console.error('[on-y-va/nouveau]', err)
    return null
  })
  const events = lists ? mergeOutings(lists[0].upcoming, lists[1].upcoming).map((o) => o.event) : []
  return (
    <div className="mx-auto max-w-xl px-4 pb-16 pt-6 md:pt-12">
      <h1 className="t-display text-ink">On y va ?</h1>
      <p className="t-body mt-2 text-text-secondary">Choisis deux ou trois sorties. Tes amis disent oui, possible ou non pour chacune, sans compte.</p>
      {!lists ? (
        <DataUnavailable className="mt-6" />
      ) : events.length < 2 ? (
        <EmptyState className="mt-6" title="Garde d’abord deux sorties" actions={[{ href: '/trois-choix', label: 'Trois choix pour ce soir' }, { href: '/agenda', label: 'L’agenda' }]}>
          Touche « Garder » sur celles qui te tentent : tu les retrouves ici.
        </EmptyState>
      ) : (
        <PollPicker events={events} nowIso={new Date().toISOString()} />
      )}
    </div>
  )
}
