import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { EventCard } from '@/components/events/event-card'
import { getInvite } from '@/lib/invites'
import { effectiveEnd } from '@/lib/paris-time'
import { ReplyForm } from './reply-form'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ token: string }> }
const load = cache(getInvite)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const invite = await load((await params).token).catch(() => null)
  const title = invite ? `On y va ? ${invite.event.title}` : 'Invitation'
  return {
    title,
    description: invite ? `${invite.hostName} te propose cette sortie. Réponds en un geste, sans compte.` : undefined,
    robots: { index: false, follow: false },
    openGraph: { title, images: [invite?.event.imageUrl ?? '/og-default.png'] },
  }
}

export default async function InvitePage({ params }: Props) {
  const { token } = await params
  const invite = await load(token)
  if (!invite) notFound()
  const now = new Date()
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
