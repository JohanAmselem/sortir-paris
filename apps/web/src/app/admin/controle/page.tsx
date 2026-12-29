import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { loadControl } from '@/lib/controle/data'
import { isAdminEmail } from '@/lib/instagram/admin'
import { getSessionUser } from '@/lib/member/api'
import { ControlView } from './view'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export const metadata: Metadata = { title: 'Contrôle du catalogue', robots: { index: false, follow: false } }

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** Page interne, même verrou que /admin/instagram : un compte administrateur, adresse confirmée. */
export default async function ControlPage({ searchParams }: Props) {
  const user = await getSessionUser()
  if (!user) redirect(`/login?next=${encodeURIComponent('/admin/controle')}`)
  if (!user.email_confirmed_at || !isAdminEmail(user.email)) notFound()
  const sp = await searchParams
  const text = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : null)
  return <ControlView data={await loadControl()} msg={text('msg')} err={text('err')} />
}
