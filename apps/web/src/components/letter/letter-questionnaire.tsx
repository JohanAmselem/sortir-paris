'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { compterLettre } from '@/components/layout/page-counter'
import { track } from '@/lib/analytics'
import type { LetterResponse } from '@/lib/api-v2/contract'
import type { Follow } from '@/lib/follows'
import { asLetterFollow, MAX_LETTER_FOLLOWS, type LetterFollow } from '@/lib/letter/followed'
import { frequencyMeta, type Frequency } from '@/lib/letter/frequency'
import { arrives } from '@/lib/letter/words'
import { writeLocalTastes } from '@/lib/local-tastes'
import { tastesFromParams, tastesSummary, type Tastes } from '@/lib/tastes'
import { cn } from '@/lib/utils'
import { FollowPicker } from './follow-picker'
import { FrequencyPicker } from './frequency-picker'
import { LetterStatusNote } from './letter-status-note'
import { LikesFields, PlaceBudgetFields } from './tastes-picker'
import { memberFollowStore, useFollowList } from './use-follow-list'
import { useMemberLetter } from './use-member-letter'

const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const btn = 't-body inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 font-semibold transition-colors disabled:opacity-60'
const TITLES = [
  ['Tu aimes quoi ?', 'Choisis tout ce qui te plaît.'],
  ['Des lieux ou des artistes à suivre ?', 'On te dit quand ils annoncent une date. Facultatif.'],
  ['Tu la veux quand ?', 'Tu peux changer d’avis à chaque lettre.'],
  ['On l’envoie où ?', 'Un e-mail de confirmation, et c’est tout.'],
] as const

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])]

/**
 * Le questionnaire de la lettre : une question par écran, et le bouton Retour du téléphone revient à la question
 * d'avant. Un membre retrouve ses goûts et sa liste, et ne donne pas d'adresse : la sienne est déjà vérifiée.
 */
export function LetterQuestionnaire({ known }: { known: LetterFollow[] }) {
  const router = useRouter()
  const params = useSearchParams()
  const letter = useMemberLetter()
  const [tastes, setTastes] = useState<Tastes>(() => tastesFromParams(new URLSearchParams(params.toString())))
  const [frequency, setFrequency] = useState<Frequency>('weekly')
  const follows = useFollowList([], letter ? memberFollowStore : null)
  const [email, setEmail] = useState('')
  const [website, setWebsite] = useState('') // honeypot
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  // Jamais plus loin que ce qui a été rempli : une adresse gardée en favori repart de la première question.
  const asked = Math.min(4, Math.max(1, Number(params.get('etape')) || 1))
  const [reached, setReached] = useState(() => (tastes.categories.length ? Math.min(asked, 2) : 1))
  const step = Math.min(asked, reached)

  const { setList } = follows
  useEffect(() => {
    if (!letter) return
    setTastes((t) => ({ ...letter.tastes, categories: union(letter.tastes.categories, t.categories), genres: union(letter.tastes.genres, t.genres), family: letter.tastes.family || t.family }))
    setFrequency(letter.frequency)
    const ctrl = new AbortController()
    fetch('/api/follows', { signal: ctrl.signal, cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<{ follows: Follow[] }>) : { follows: [] }))
      .then((d) => setList(d.follows.map(asLetterFollow)))
      .catch(() => {})
    return () => ctrl.abort()
  }, [letter, setList])

  // Une nouvelle question : on la lit depuis le haut, au clavier et avec VoiceOver aussi.
  const title = useRef<HTMLHeadingElement>(null)
  const shown = useRef(step)
  const counted = useRef(false)
  useEffect(() => {
    if (step > 1 && !counted.current) {
      counted.current = true
      compterLettre('lettre_commencee')
    }
    if (shown.current === step && !done) return
    shown.current = step
    title.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [step, done])

  const source = params.get('de') === 'accueil' ? 'accueil' : 'page'
  const go = (n: number) => {
    setError(null)
    setReached((r) => Math.max(r, n))
    const p = new URLSearchParams(params.toString())
    p.set('etape', String(n))
    router.push(`/newsletter?${p}`, { scroll: false })
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = email.trim()
    if (!letter && !MAIL.test(value)) return setError('Cette adresse e-mail ne semble pas valide.')
    setBusy(true)
    setError(null)
    try {
      const [url, method, body] = letter
        ? ['/api/v2/letter', 'PUT', { subscribe: true, tastes, frequency, source: 'site' }]
        : [
            '/api/newsletter',
            'POST',
            {
              email: value, tastes, frequency, website, source,
              venueIds: follows.list.filter((f) => f.kind === 'venue').map((f) => f.id).slice(0, MAX_LETTER_FOLLOWS),
              artists: follows.list.filter((f) => f.kind === 'artist').map((f) => f.label).slice(0, MAX_LETTER_FOLLOWS),
            },
          ]
      const res = await fetch(url as string, { method: method as string, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = (await res.json().catch(() => ({}))) as { error?: string; confirmBy?: string } & Partial<LetterResponse>
      if (!res.ok) throw new Error(data.error ?? 'L’inscription n’a pas abouti. Réessaie dans un instant.')
      track('newsletter_signup', { source })
      compterLettre('lettre_terminee')
      if (!letter) writeLocalTastes(tastes)
      setDone(
        letter
          ? `C’est fait. ${arrives('prochaine', data.nextLetter ?? null)}`
          : data.confirmBy === 'email'
            ? 'Presque fini : clique sur le lien reçu par e-mail pour confirmer.'
            : 'C’est noté. On t’écrit très vite pour confirmer.'
      )
    } catch (err) {
      setError(err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const names = useMemo(() => follows.list.map((f) => f.label).join(', '), [follows.list])

  if (!done && (letter?.status === 'active' || letter?.status === 'paused')) {
    return (
      <>
        <h1 className="t-title1 text-ink">La lettre qui te ressemble</h1>
        <LetterStatusNote letter={letter} className="mt-6" />
      </>
    )
  }
  if (done) {
    return (
      <>
        <h1 ref={title} tabIndex={-1} className="t-title1 text-ink outline-none">
          La lettre qui te ressemble
        </h1>
        <LetterStatusNote text={done} letter={letter} className="mt-6" />
      </>
    )
  }

  const [question, hint] = TITLES[step - 1]
  return (
    <>
      <div className="t-small flex items-center justify-between font-semibold text-text-muted">
        <span>La lettre qui te ressemble</span>
        <span>{step} sur 4</span>
      </div>
      <div className="mt-3 flex gap-1.5" aria-hidden>
        {TITLES.map(([t], i) => (
          <span key={t} className={cn('h-1 flex-1 rounded-full', i < step ? 'bg-accent' : 'bg-border-strong')} />
        ))}
      </div>
      <h1 ref={title} tabIndex={-1} className="t-title1 mt-7 text-ink outline-none">
        {question}
      </h1>
      <p className="t-body mt-2 text-text-secondary">{step === 4 && letter ? `À ${letter.email}, l’adresse de ton compte.` : hint}</p>

      <div className="mt-6">
        {step === 1 && (
          <div className="space-y-7">
            <LikesFields value={tastes} onChange={setTastes} titled={false} />
          </div>
        )}
        {step === 2 && <FollowPicker value={follows.list} onAdd={follows.add} onRemove={follows.remove} known={known} error={follows.error} />}
        {step === 3 && (
          <div className="space-y-5">
            <FrequencyPicker value={frequency} onChange={setFrequency} legend={question} />
            <PlaceBudgetFields value={tastes} onChange={setTastes} />
          </div>
        )}
        {step === 4 && (
          <form id="lettre-envoi" onSubmit={submit} noValidate className="relative">
            <div className="rounded-2xl border border-border bg-surface p-5">
              <h2 className="t-small font-semibold text-text-muted">Ta lettre</h2>
              <p className="t-body mt-1 font-semibold text-ink">{tastesSummary(tastes)}</p>
              {names && <p className="t-body mt-1 line-clamp-3 text-text-secondary">{names}</p>}
              <p className="t-body mt-1 text-text-secondary">{frequencyMeta(frequency).line}</p>
            </div>
            {!letter && (
              <>
                <label htmlFor="lettre-email" className="sr-only">
                  Ton adresse e-mail
                </label>
                <input
                  id="lettre-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="toi@exemple.fr"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'lettre-erreur' : undefined}
                  className="t-body mt-5 h-12 w-full rounded-full border border-border-strong bg-surface px-5 text-ink placeholder:text-text-muted focus:border-accent focus:outline-none"
                />
                <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
                  <label htmlFor="lettre-site">Site web</label>
                  <input id="lettre-site" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
                </div>
              </>
            )}
            <p className="t-small mt-3 text-text-muted">
              Désinscription en un clic. On ne sait pas si tu ouvres la lettre ni sur quoi tu cliques.{' '}
              <Link href="/confidentialite" className="underline underline-offset-2 hover:text-ink">
                Tes données
              </Link>
            </p>
          </form>
        )}
      </div>

      {error && (
        <p id="lettre-erreur" role="alert" className="t-small mt-3 font-medium text-error">
          {error}
        </p>
      )}
      <div className="mt-8 flex items-center gap-3">
        {step > 1 && (
          <button type="button" onClick={() => go(step - 1)} className={`${btn} border border-border-strong text-ink hover:border-ink`}>
            Retour
          </button>
        )}
        {step < 4 ? (
          <button key="suite" type="button" onClick={() => go(step + 1)} className={`${btn} flex-1 bg-ink text-paper hover:bg-ink-soft sm:flex-none`}>
            Continuer
          </button>
        ) : (
          <button key="envoi" type="submit" form="lettre-envoi" disabled={busy || letter === undefined} className={`${btn} flex-1 bg-ink text-paper hover:bg-ink-soft sm:flex-none`}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Recevoir ma lettre
          </button>
        )}
      </div>
    </>
  )
}
