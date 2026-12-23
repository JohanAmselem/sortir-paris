'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { TastesPicker } from '@/components/letter/tastes-picker'
import type { LetterStatus } from '@/lib/api-v2/contract'
import type { Tastes } from '@/lib/tastes'

type Action = 'tastes' | 'pause' | 'resume' | 'stop'
const btn = 't-body inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 font-semibold transition-colors disabled:opacity-60'
const solid = `${btn} bg-ink text-paper hover:bg-ink-soft`
const ghost = `${btn} border border-border-strong text-ink hover:border-ink`

const DONE: Record<Action, string> = {
  tastes: 'C’est enregistré : ta prochaine lettre en tiendra compte.',
  pause: 'Pas de lettre pendant un mois. Elle reprendra toute seule.',
  resume: 'C’est reparti : à jeudi.',
  stop: 'C’est fait, tu ne recevras plus la lettre.',
}

/** Réglages de la lettre par le lien reçu : aucun mot de passe, et rien ne change sans un clic ici. */
export function ManageLetter({ token, initialStatus, initialTastes, intent }: { token: string; initialStatus: LetterStatus; initialTastes: Tastes; intent: 'gouts' | 'moins' | 'pause' | 'stop' }) {
  const [status, setStatus] = useState(initialStatus)
  const [tastes, setTastes] = useState(initialTastes)
  const [busy, setBusy] = useState<Action | null>(null)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  const run = async (action: Action) => {
    setBusy(action)
    setNote(null)
    try {
      const res = await fetch('/api/newsletter/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action, ...(action === 'tastes' ? { tastes } : {}) }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Rien n’a changé. Réessaie dans un instant.')
      if (action === 'pause') setStatus('paused')
      if (action === 'resume') setStatus('active')
      if (action === 'stop') setStatus('off')
      setNote({ ok: true, text: DONE[action] })
    } catch (err) {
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
    <section aria-label="Pause ou arrêt" className="flex flex-wrap gap-2">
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
  const first = intent === 'stop' || intent === 'pause'
  return (
    <div className="space-y-8">
      {message}
      {first ? stopOrPause : picker}
      <hr className="border-border" />
      {first ? picker : stopOrPause}
      <p className="t-small text-text-muted">
        <Link href="/confidentialite" className="underline underline-offset-2">
          Ce qu’on garde sur toi
        </Link>
      </p>
    </div>
  )
}
