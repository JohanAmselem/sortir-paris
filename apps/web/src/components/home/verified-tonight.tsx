import { ShieldCheck } from 'lucide-react'
import { EventCard } from '@/components/events/event-card'
import { SectionHeader } from '@/components/events/blocks'
import { seenAt, verifiedTitle } from '@/lib/verified-tonight'
import type { VerifiedCard } from '@/lib/verified-tonight-server'

/** Une à trois sorties relues à la main ce soir ; rien si aucune ne l'a été (IDE-003). */
export function VerifiedTonight({ list, now }: { list: VerifiedCard[]; now: Date }) {
  if (!list.length) return null
  return (
    <section aria-labelledby="verifiees-titre" className="px-4 pt-10">
      <SectionHeader id="verifiees-titre" title={verifiedTitle(list.length)} />
      <p className="t-small mt-2 flex gap-2 text-text-secondary">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-free" aria-hidden />
        Heure, prix et places relus sur le site du lieu entre 18&nbsp;h et 18&nbsp;h&nbsp;30. Sans preuve, on ne montre pas.
      </p>
      <ul className="mt-4 grid gap-4 md:grid-cols-3">
        {list.map(({ event, checkedAt }) => (
          <li key={event.id} className="rounded-2xl border border-border bg-surface p-3">
            <EventCard event={event} variant="card" now={now} />
            <p className="t-small mt-2 flex items-center gap-1.5 font-semibold text-free">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
              {seenAt(checkedAt)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  )
}
