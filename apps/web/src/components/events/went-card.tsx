'use client'

import Link from 'next/link'
import { useState } from 'react'
import { track } from '@/lib/analytics'
import type { OutingAnswer } from '@/lib/api-v2/contract'

const ANSWERS: Array<{ value: OutingAnswer; label: string }> = [
  { value: 'loved', label: 'J’ai adoré' },
  { value: 'went', label: 'J’y étais' },
  { value: 'missed', label: 'Pas allé' },
]

/** « Tu y es allé ? » : une question à la fois, un geste pour répondre. */
export function WentCard({ eventId, title, venue }: { eventId: string; title: string; venue: { name: string; slug: string } | null }) {
  const [answer, setAnswer] = useState<OutingAnswer | null>(null)
  const [error, setError] = useState(false)

  const send = async (value: OutingAnswer) => {
    setError(false)
    setAnswer(value)
    const res = await fetch('/api/v2/outings/feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventId, answer: value }) }).catch(() => null)
    if (!res?.ok) {
      setAnswer(null)
      setError(true)
      return
    }
    track('outing_feedback', { answer: value })
  }

  return (
    <section aria-label="Tu y es allé ?" className="mt-5 rounded-2xl border border-border bg-surface p-4">
      {answer ? (
        <p role="status" className="t-body text-ink">
          C’est noté.{' '}
          {answer === 'loved' && venue && (
            <Link href={`/lieux/${venue.slug}`} className="font-semibold text-accent underline underline-offset-2">
              Voir ce qui passe à {venue.name}
            </Link>
          )}
        </p>
      ) : (
        <>
          <h2 className="t-small text-text-muted">Tu y es allé ?</h2>
          <p className="t-body mt-0.5 line-clamp-2 font-bold text-ink">{title}</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {ANSWERS.map((a) => (
              <button key={a.value} type="button" onClick={() => send(a.value)} className="t-small min-h-11 rounded-xl border border-border-strong px-1 font-semibold text-ink hover:border-ink">
                {a.label}
              </button>
            ))}
          </div>
          {error && (
            <p role="alert" className="t-small mt-2 text-error">
              Ta réponse n’est pas partie. Réessaie.
            </p>
          )}
        </>
      )}
    </section>
  )
}
