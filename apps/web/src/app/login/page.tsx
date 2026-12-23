import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/member/api'
import { safeNext } from '@/lib/member/safe-next'
import { LoginForm } from './login-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Se connecter',
  description: 'Connecte-toi à Paname Club pour garder tes sorties, suivre tes artistes et recevoir tes idées de sorties.',
  robots: { index: false, follow: true },
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>
}) {
  const sp = await searchParams
  const next = safeNext(first(sp.next))
  if (await getSessionUser()) redirect(next)

  return (
    <div className="mx-auto max-w-md px-4 pb-16 pt-8 md:pt-16">
      <h1 className="t-display text-ink">Connexion</h1>
      <p className="t-body mt-2 text-text-secondary">Garde tes sorties, suis tes artistes, reçois tes idées. Gratuit.</p>
      <section aria-label="Connexion" className="mt-6">
        <LoginForm next={next} authError={Boolean(first(sp.error))} />
      </section>
    </div>
  )
}
