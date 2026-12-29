'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { CATEGORY_BY_SLUG } from '@/lib/events/taxonomy'
import { MUSIC_CATEGORIES, toggleCategory, EMPTY_TASTES, type Tastes } from '@/lib/tastes'
import { Tile } from './tastes-picker'
import { useMemberLetter } from './use-member-letter'

const FIRST = ['concerts', 'expos', 'theatre', 'spectacles', 'soirees']

/** La suite du questionnaire : la musique demande encore son style, le reste passe aux lieux et aux artistes. */
export function questionnaireHref(t: Tastes, more = false): string {
  const p = new URLSearchParams()
  if (t.categories.length) p.set('cat', t.categories.join(','))
  const styled = t.categories.some((c) => MUSIC_CATEGORIES.includes(c))
  p.set('etape', !more && t.categories.length && !styled ? '2' : '1')
  p.set('de', 'accueil')
  return `/newsletter?${p}`
}

/** Le bloc de l'accueil : il pose tout de suite la première question. Absent pour qui reçoit déjà la lettre. */
export function LetterInvite() {
  const [tastes, setTastes] = useState<Tastes>(EMPTY_TASTES)
  const letter = useMemberLetter()
  if (letter?.status === 'active' || letter?.status === 'paused') return null
  return (
    <section aria-labelledby="lettre-accueil" className="mx-4 mt-10 rounded-2xl border border-border bg-surface p-5 md:p-8">
      <h2 id="lettre-accueil" className="t-title2 text-ink">
        La lettre qui te ressemble
      </h2>
      <p className="t-body mt-2 text-text-secondary">Tes sorties, tes lieux, tes artistes. Au rythme que tu choisis.</p>
      <p id="lettre-question" className="t-title3 mt-5 text-ink">
        Tu aimes quoi ?
      </p>
      <div role="group" aria-labelledby="lettre-question" className="mt-3 flex flex-wrap gap-2">
        {FIRST.map((slug) => (
          <Tile key={slug} on={tastes.categories.includes(slug)} onClick={() => setTastes(toggleCategory(tastes, slug))}>
            {CATEGORY_BY_SLUG[slug].plural}
          </Tile>
        ))}
        <Link href={questionnaireHref(tastes, true)} className="t-small inline-flex min-h-11 items-center rounded-full border border-border-strong px-4 font-semibold text-ink transition-colors hover:border-ink">
          Plus de choix
        </Link>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link href={questionnaireHref(tastes)} className="t-body inline-flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-6 font-semibold text-paper transition-colors hover:bg-ink-soft">
          Continuer
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
        <span className="t-small text-text-muted">4 questions. Gratuit, sans mot de passe.</span>
      </div>
    </section>
  )
}
