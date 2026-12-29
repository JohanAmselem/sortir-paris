'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Loader2, Mail } from 'lucide-react'
import { track } from '@/lib/analytics'
import { writeLocalTastes } from '@/lib/local-tastes'
import { EMPTY_TASTES, type Tastes } from '@/lib/tastes'
import type { LetterResponse } from '@/lib/api-v2/contract'
import { arrives } from '@/lib/letter/words'
import { cn } from '@/lib/utils'
import { LetterStatusNote } from './letter-status-note'
import { TastesPicker } from './tastes-picker'
import { useMemberLetter } from './use-member-letter'

interface Props {
  source: string
  className?: string
}

const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const primary =
  't-body inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-ink px-6 font-semibold text-paper transition-colors hover:bg-ink-soft disabled:opacity-60'

/**
 * Le petit formulaire des fiches et des pages de mois : l'e-mail d'abord, les goûts s'ouvrent ensuite, au même
 * endroit. Un membre l'active d'un geste (adresse déjà vérifiée). Le questionnaire complet est sur /newsletter.
 */
function LetterSignup({ source, className }: Props) {
  const letter = useMemberLetter()
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('') // honeypot
  const [tastes, setTastes] = useState<Tastes>(EMPTY_TASTES)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  // Le formulaire disparaît et la page raccourcit : sans ça, la réponse reste hors de l'écran.
  const answer = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (!done) return
    answer.current?.focus({ preventScroll: true })
    answer.current?.scrollIntoView({ block: 'center' })
  }, [done])

  const send = async (url: string, method: string, body: unknown) => {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = (await res.json().catch(() => ({}))) as { error?: string; confirmBy?: string } & Partial<LetterResponse>
      if (!res.ok) throw new Error(data.error ?? 'L’inscription n’a pas abouti. Réessaie dans un instant.')
      track('newsletter_signup', { source })
      return data
    } catch (err) {
      setError(err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message)
      return null
    } finally {
      setBusy(false)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (letter) {
      const saved = await send('/api/v2/letter', 'PUT', { subscribe: true, tastes: letter.tastes, source: 'site' })
      if (saved) setDone(`C’est fait. ${arrives('prochaine', saved.nextLetter ?? null)}`)
      return
    }
    const value = email.trim()
    if (!MAIL.test(value)) {
      setError('Cette adresse e-mail ne semble pas valide.')
      return
    }
    if (!open) {
      setError(null)
      setOpen(true)
      return
    }
    const data = await send('/api/newsletter', 'POST', { email: value, tastes, website, source })
    if (!data) return
    writeLocalTastes(tastes)
    setDone(data.confirmBy === 'email' ? 'Presque fini : clique sur le lien reçu par e-mail pour confirmer.' : 'C’est noté. On t’écrit très vite pour confirmer.')
  }

  if (done || letter?.status === 'active' || letter?.status === 'paused') return <LetterStatusNote ref={answer} text={done ?? undefined} letter={letter} className={className} />

  const id = `lettre-${source}`
  return (
    <form onSubmit={submit} noValidate className={cn('relative', className)}>
      {!letter && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor={id} className="sr-only">
            Ton adresse e-mail
          </label>
          <input
            id={id}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="toi@exemple.fr"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-erreur` : undefined}
            // h-12 + shrink-0 : dans une colonne flex, « flex-1 » écrasait le champ sur mobile.
            className="t-body h-12 w-full shrink-0 rounded-full border border-border-strong bg-surface px-5 text-ink placeholder:text-text-muted focus:border-accent focus:outline-none sm:min-w-0 sm:flex-1"
          />
          {!open && (
            <button type="submit" className={primary}>
              Recevoir la lettre
            </button>
          )}
        </div>
      )}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={`${id}-site`}>Site web</label>
        <input id={`${id}-site`} type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      {open && !letter && (
        <div className="mt-6">
          <TastesPicker value={tastes} onChange={setTastes} />
        </div>
      )}
      {(open || letter) && (
        <button type="submit" disabled={busy} className={cn(primary, 'w-full sm:w-auto', !letter && 'mt-6')}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Mail className="h-4 w-4" aria-hidden />}
          Recevoir la lettre
        </button>
      )}
      {error && (
        <p id={`${id}-erreur`} className="t-small mt-2 font-medium text-error" role="alert">
          {error}
        </p>
      )}
      <p className="t-small mt-3 text-text-muted">
        {letter ? `Envoyée à ${letter.email}. ` : ''}Un e-mail le jeudi, désinscription en un clic.{' '}
        <Link href="/confidentialite" className="underline underline-offset-2 hover:text-ink">
          Tes données
        </Link>
      </p>
    </form>
  )
}

/** Le bloc à poser au bas d'une page : jamais de fenêtre qui s'ouvre toute seule. */
export function LetterBlock({ source, className }: { source: string; className?: string }) {
  return (
    <section aria-labelledby={`lettre-titre-${source}`} className={cn('rounded-2xl border border-border bg-surface p-5 md:grid md:grid-cols-2 md:gap-10 md:p-8', className)}>
      <div>
        <h2 id={`lettre-titre-${source}`} className="t-title2 text-ink">
          La lettre Paname
        </h2>
        <p className="t-body mt-2 text-text-secondary">Chaque jeudi, les sorties qui te ressemblent.</p>
      </div>
      <LetterSignup source={source} className="mt-4 md:mt-0" />
    </section>
  )
}
