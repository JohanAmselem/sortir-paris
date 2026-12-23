import type { Metadata } from 'next'
import Link from 'next/link'
import { Bookmark, ChevronRight, Mic2, Settings } from 'lucide-react'
import { requireUser } from '@/lib/member/api'
import { getMemberOverview } from '@/lib/member/member'
import { getFollowFeed } from '@/lib/member/follows'
import { bucketNow } from '@/lib/events/query'
import { LogoutButton } from './_components/logout-button'
import { FollowsSection } from './_components/follows-section'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Mon compte',
  robots: { index: false, follow: false },
}

export default async function ComptePage() {
  const user = await requireUser('/compte')
  const [overview, feed] = await Promise.all([getMemberOverview(user.id), getFollowFeed(user.id)])
  const now = bucketNow()
  const name = overview?.name ?? user.email?.split('@')[0] ?? 'Membre'
  const artistCount = feed.follows.filter((f) => f.kind === 'artist').length

  const links = [
    { href: '/mes-sorties', icon: Bookmark, label: 'Mes sorties', desc: overview ? `${overview.upcomingSaved} à venir` : 'Gardées et « J’y vais »' },
    { href: '/compte/artistes', icon: Mic2, label: 'Mes artistes', desc: artistCount > 0 ? `${artistCount} suivi${artistCount > 1 ? 's' : ''}, alertes et rappels` : 'Alertes et rappels' },
    { href: '/compte/parametres', icon: Settings, label: 'Réglages', desc: 'Goûts, lettre, agenda, compte' },
  ]

  return (
    <div className="mx-auto max-w-3xl px-4 pb-10 pt-6 md:pt-10">
      <header className="min-w-0">
        <h1 className="t-display truncate text-ink">{name}</h1>
        <p className="t-small mt-1 break-words text-text-secondary">{user.email}</p>
      </header>

      <nav aria-label="Mon compte" className="mt-8">
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
          {links.map((l) => {
            const Icon = l.icon
            return (
              <li key={l.href}>
                <Link href={l.href} className="flex min-h-16 items-center gap-4 px-5 py-3 transition-colors hover:bg-surface-hover">
                  <Icon className="h-5 w-5 shrink-0 text-accent" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="t-body block font-semibold text-ink">{l.label}</span>
                    <span className="t-small block truncate text-text-muted">{l.desc}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-text-muted" aria-hidden />
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      <FollowsSection feed={feed} now={now} />

      <div className="mt-10">
        <LogoutButton />
      </div>
    </div>
  )
}
