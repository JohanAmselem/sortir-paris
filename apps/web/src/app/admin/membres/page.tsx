import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { DataUnavailable } from '@/components/events/blocks'
import { isAdminEmail } from '@/lib/instagram/admin'
import { loadMembers } from '@/lib/membres/data'
import { getSessionUser } from '@/lib/member/api'
import { MembersView } from './view'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = { title: 'Membres', robots: { index: false, follow: false } }

/** Page interne, même verrou que /admin/instagram : un compte administrateur, adresse confirmée. Lecture seule. */
export default async function MembersPage() {
  const user = await getSessionUser()
  if (!user) redirect(`/login?next=${encodeURIComponent('/admin/membres')}`)
  if (!user.email_confirmed_at || !isAdminEmail(user.email)) notFound()
  const data = await loadMembers().catch((err) => {
    console.error('[admin/membres]', err instanceof Error ? err.message : 'erreur inconnue')
    return null
  })
  if (!data) return <DataUnavailable className="mx-auto mt-10 max-w-6xl px-4" />
  return <MembersView {...data} nowIso={new Date().toISOString()} />
}
