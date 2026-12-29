import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { EventCard } from '@/components/events/event-card'
import { getInvite } from '@/lib/invites'
import { effectiveEnd } from '@/lib/paris-time'
import { getPoll } from '@/lib/polls'
import { PollForm } from './poll-form'
import { ReplyForm } from './reply-form'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ token: string }> }
/** Une sortie (invitation) ou plusieurs (choix) : la même adresse pour les deux. */
const load = cache(async (token: string) => {
  const invite = await getInvite(token)
  return invite ? { invite, poll: null } : { invite: null, poll: await getPoll(token) }
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await load((await params).token).catch(() => null)
  const first = found?.invite?.event ?? found?.poll?.events[0]
  const host = found?.invite?.hostName ?? found?.poll?.hostName
  const title = !first ? 'Invitation' : (found?.poll?.events.length ?? 0) > 1 ? `On y va ? ${found!.poll!.events.length} sorties au choix` : `On y va ? ${first.title}`
  return {
    title,
    description: host ? `${host} te propose ${(found?.poll?.events.length ?? 0) > 1 ? 'de choisir une sortie' : 'cette sortie'}. Réponds en un geste, sans compte.` : undefined,
    robots: { index: false, follow: false },
    openGraph: { title, images: [first?.imageUrl ?? '/og-default.png'] },
  }
}

export default async function InvitePage({ params }: Props) {
  const { token } = await params
  const { invite, poll } = await load(token)
  const now = new Date()
  if (poll) {
    return (
      <div className="mx-auto max-w-xl px-4 pb-16 pt-8 md:pt-12">
        <p className="t-body text-text-secondary">{poll.hostName} te propose{poll.events.length > 1 ? ' de choisir' : ''}</p>
        <h1 className="t-display mb-5 mt-1 text-ink">On y va ?</h1>
        <PollForm token={token} events={poll.events} initial={poll.replies} hostName={poll.hostName} nowIso={now.toISOString()} past={poll.events.filter((e) => effectiveEnd(e) < now).map((e) => e.id)} />
      </div>
    )
  }
  if (!invite) notFound()
  const closed = effectiveEnd(invite.event) < now
  return (
    <div className="mx-auto max-w-xl px-4 pb-16 pt-8 md:pt-12">
      <p className="t-body text-text-secondary">{invite.hostName} te propose</p>
      <h1 className="t-display mt-1 text-ink">On y va ?</h1>
      <div className="mt-5 rounded-2xl border border-border bg-surface px-3">
        <EventCard event={invite.event} variant="row" now={now} showSave={false} />
      </div>
      {closed && <p className="t-body mt-5 text-text-secondary">Cette sortie est passée.</p>}
      <div className="mt-6">
        <ReplyForm token={token} initial={invite.replies} closed={closed} hostName={invite.hostName} />
      </div>
    </div>
  )
}
