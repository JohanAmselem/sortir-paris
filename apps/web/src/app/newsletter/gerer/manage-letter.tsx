'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { FollowPicker } from '@/components/letter/follow-picker'
import { FrequencyPicker } from '@/components/letter/frequency-picker'
import { TastesPicker } from '@/components/letter/tastes-picker'
import { tokenFollowStore, useFollowList } from '@/components/letter/use-follow-list'
import type { LetterStatus } from '@/lib/api-v2/contract'
import type { LetterFollow } from '@/lib/letter/followed'
import { frequencyMeta, type Frequency } from '@/lib/letter/frequency'
import { issueDay } from '@/lib/letter/words'
import type { Tastes } from '@/lib/tastes'

type Action = 'tastes' | 'frequency' | 'pause' | 'resume' | 'stop'
type Intent = 'gouts' | 'moins' | 'rythme' | 'suivis' | 'pause' | 'stop'
interface Props {
  token: string
  initial: { status: LetterStatus; tastes: Tastes; frequency: Frequency; follows: LetterFollow[] }
  known: LetterFollow[]
  intent: Intent
}
const btn = 't-body inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 font-semibold transition-colors disabled:opacity-60'
const solid = `${btn} bg-ink text-paper hover:bg-ink-soft`
const ghost = `${btn} border border-border-strong text-ink hover:border-ink`

const DONE: Record<Action, (f: Frequency) => string> = {
  tastes: () => 'C’est enregistré : ta prochaine lettre en tiendra compte.',
  frequency: (f) => `C’est noté : ${frequencyMeta(f).every}.`,
  pause: () => 'Pas de lettre pendant un mois. Elle reprendra toute seule.',
  resume: () => 'C’est reparti.',
  stop: () => 'C’est fait, tu ne recevras plus la lettre.',
}

/** Réglages de la lettre par le lien reçu : aucun mot de passe, et rien ne change sans un clic ici. */
export function ManageLetter({ token, initial, known, intent }: Props) {
  const [status, setStatus] = useState(initial.status)
  const [tastes, setTastes] = useState(initial.tastes)
  const [frequency, setFrequency] = useState(initial.frequency)
  const [store] = useState(() => tokenFollowStore(token))
  const follows = useFollowList(initial.follows, store)
  const [busy, setBusy] = useState<Action | null>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  const run = async (action: Action, rhythm = frequency) => {
    const before = frequency
    setBusy(action)
    setNote(null)
    setFrequency(rhythm)
    try {
      const res = await fetch('/api/newsletter/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action, ...(action === 'tastes' ? { tastes } : action === 'frequency' ? { frequency: rhythm } : {}) }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string; nextLetter?: string | null }
      if (!res.ok) throw new Error(data.error ?? 'Rien n’a changé. Réessaie dans un instant.')
      if (action === 'pause') setStatus('paused')
      if (action === 'resume') setStatus('active')
      if (action === 'stop') setStatus('off')
      setNote({ ok: true, text: `${DONE[action](rhythm)}${data.nextLetter ? ` Prochaine lettre : ${issueDay(data.nextLetter)}.` : ''}` })
    } catch (err) {
      setFrequency(before)
      setNote({ ok: false, text: err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message })
    } finally {
      setBusy(null)
    }
  }

  const spin = (a: Action) => busy === a && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
  const message = note && (
    <p className={`t-body rounded-xl p-4 font-semibold ${note.ok ? 'bg-accent-soft text-accent' : 'bg-neon-soft text-ink'}`} role={note.ok ? 'status' : 'alert'}>
      {note.text}
    </p>
  )

  if (status === 'off') {
    return (
      <div className="space-y-5">
        {message ?? <p className="t-body text-text-secondary">Tu ne reçois plus la lettre.</p>}
        <button type="button" disabled={!!busy} onClick={() => run('resume')} className={ghost}>
          {spin('resume')}
          La recevoir à nouveau
        </button>
      </div>
    )
  }

  const stopOrPause = (
    <section key="arret" aria-label="Pause ou arrêt" className="flex flex-wrap gap-2">
      {status === 'paused' ? (
        <button type="button" disabled={!!busy} onClick={() => run('resume')} className={intent === 'pause' ? solid : ghost}>
          {spin('resume')}
          Reprendre la lettre
        </button>
      ) : (
        <button type="button" disabled={!!busy} onClick={() => run('pause')} className={intent === 'pause' ? solid : ghost}>
          {spin('pause')}
          Une pause d’un mois
        </button>
      )}
      <button type="button" disabled={!!busy} onClick={() => run('stop')} className={intent === 'stop' ? solid : ghost}>
        {spin('stop')}
        Me désinscrire
      </button>
    </section>
  )
  const picker = (
    <form
      key="gouts"
      onSubmit={(e) => {
        e.preventDefault()
        void run('tastes')
      }}
    >
      {intent === 'moins' && <p className="t-body mb-5 text-text-secondary">Décoche ce que tu veux voir moins souvent.</p>}
      <TastesPicker value={tastes} onChange={setTastes} />
      <button type="submit" disabled={!!busy} className={`${solid} mt-6`}>
        {spin('tastes')}
        Enregistrer mes goûts
      </button>
    </form>
  )
  const rhythm = (
    <section key="rythme" aria-labelledby="lettre-rythme">
      <h2 id="lettre-rythme" className="t-title3 mb-3 text-ink">
        Tu la veux quand ?
      </h2>
      <FrequencyPicker value={frequency} onChange={(f) => run('frequency', f)} legend="Tu la veux quand ?" disabled={!!busy} />
    </section>
  )
  const followed = (
    <section key="suivis" aria-labelledby="lettre-suivis">
      <h2 id="lettre-suivis" className="t-title3 text-ink">
        Tes lieux et tes artistes
      </h2>
      <p className="t-body mb-4 mt-1 text-text-secondary">Leurs nouvelles dates ouvrent ta lettre. Enregistré tout de suite.</p>
      <FollowPicker value={follows.list} onAdd={follows.add} onRemove={follows.remove} known={known} error={follows.error} />
    </section>
  )
  // Ce que la personne est venue faire d'abord ; le reste dans le même ordre pour tout le monde.
  const wanted = { gouts: picker, moins: picker, rythme: rhythm, suivis: followed, pause: stopOrPause, stop: stopOrPause }[intent]
  const parts = [wanted, ...[picker, followed, rhythm, stopOrPause].filter((p) => p !== wanted)]
  return (
    <div className="space-y-8">
      {message}
      {parts.map((part, i) => (
        <div key={part.key} className={i ? 'border-t border-border pt-8' : undefined}>
          {part}
        </div>
      ))}
      <p className="t-small text-text-muted">
        <Link href="/confidentialite" className="underline underline-offset-2">
          Ce qu’on garde sur toi
        </Link>
      </p>
    </div>
  )
}
