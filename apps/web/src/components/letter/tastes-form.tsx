'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { LetterResponse, LetterStatus } from '@/lib/api-v2/contract'
import { formatLongDay } from '@/lib/paris-time'
import type { LetterFollow } from '@/lib/letter/followed'
import { frequencyMeta, type Frequency } from '@/lib/letter/frequency'
import { arrives, issueDay } from '@/lib/letter/words'
import type { Tastes } from '@/lib/tastes'
import { FollowPicker } from './follow-picker'
import { FrequencyPicker } from './frequency-picker'
import { TastesPicker } from './tastes-picker'
import { memberFollowStore, useFollowList } from './use-follow-list'

const btn = 't-body inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 font-semibold transition-colors disabled:opacity-60'
const ghost = `${btn} border border-border-strong text-ink hover:border-ink`

/** Goûts, lieux, artistes et lettre d'un membre (Préférences). Un seul enregistrement pour « Pour toi » et la lettre. */
export function MemberTastesForm({ letter, follows: initialFollows, known }: { letter: LetterResponse; follows: LetterFollow[]; known: LetterFollow[] }) {
  const [state, setState] = useState(letter)
  const [tastes, setTastes] = useState<Tastes>(letter.tastes)
  const [frequency, setFrequency] = useState<Frequency>(letter.frequency)
  const follows = useFollowList(initialFollows, memberFollowStore)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  const put = async (body: { tastes?: Tastes; subscribe?: boolean; frequency?: Frequency }, ok: (l: LetterResponse) => string) => {
    setBusy(true)
    setNote(null)
    try {
      const res = await fetch('/api/v2/letter', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (res.status === 401) {
        window.location.href = `/login?next=${encodeURIComponent('/compte/parametres')}`
        return
      }
      const data = (await res.json().catch(() => ({}))) as LetterResponse & { error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Rien n’a été enregistré. Réessaie.')
      setState(data)
      setNote({ ok: true, text: ok(data) })
    } catch (err) {
      setFrequency(state.frequency)
      setNote({ ok: false, text: err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const on = state.status === 'active' || state.status === 'paused'
  return (
    <div className="space-y-10">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void put({ tastes }, () => 'Goûts enregistrés.')
        }}
      >
        <TastesPicker value={tastes} onChange={setTastes} />
        <button type="submit" disabled={busy} className={`${btn} mt-6 bg-ink text-paper hover:bg-ink-soft`}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Enregistrer
        </button>
      </form>
      <section aria-labelledby="lettre-suivis">
        <h2 id="lettre-suivis" className="t-title3 text-ink">
          Tes lieux et tes artistes
        </h2>
        <p className="t-body mb-4 mt-1 text-text-secondary">On te dit quand ils annoncent une date. Enregistré tout de suite.</p>
        <FollowPicker value={follows.list} onAdd={follows.add} onRemove={follows.remove} known={known} error={follows.error} />
      </section>
      <section aria-labelledby="lettre-reglage" className="rounded-2xl border border-border bg-surface p-5">
        <h2 id="lettre-reglage" className="t-title3 text-ink">
          La lettre Paname
        </h2>
        <p className="t-body mt-1 text-text-secondary">{LETTER_TEXT[state.status](state)}</p>
        <div className="mt-4">
          <FrequencyPicker
            value={frequency}
            legend="Tu la veux quand ?"
            disabled={busy}
            onChange={(f) => {
              setFrequency(f)
              // Déjà inscrit : le nouveau rythme compte tout de suite. Sinon il part avec l'inscription.
              if (on) void put({ frequency: f }, (l) => `C’est noté : ${frequencyMeta(l.frequency).every}.`)
            }}
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {state.status !== 'active' && (
            <button type="button" disabled={busy} onClick={() => put({ subscribe: true, tastes, frequency }, (l) => `C’est fait. ${arrives('prochaine', l.nextLetter)}`)} className={`${btn} bg-ink text-paper hover:bg-ink-soft`}>
              {state.status === 'paused' ? 'Reprendre' : 'Recevoir la lettre'}
            </button>
          )}
          {on && (
            <button type="button" disabled={busy} onClick={() => put({ subscribe: false }, () => 'Tu ne recevras plus la lettre.')} className={ghost}>
              Ne plus la recevoir
            </button>
          )}
        </div>
      </section>
      <p className="t-small min-h-6 font-medium" role={note && !note.ok ? 'alert' : 'status'}>
        {note && <span className={note.ok ? 'text-free' : 'text-error'}>{note.text}</span>}
      </p>
    </div>
  )
}

const LETTER_TEXT: Record<LetterStatus, (s: LetterResponse) => string> = {
  none: () => 'Un e-mail avec des sorties choisies selon tes goûts, au rythme que tu veux.',
  off: () => 'Tu ne la reçois plus. Tu peux la reprendre quand tu veux.',
  pending: () => 'Inscription pas encore confirmée.',
  active: (s) => `Envoyée ${frequencyMeta(s.frequency).every} à ${s.email}.${s.nextLetter ? ` Prochaine : ${issueDay(s.nextLetter)}.` : ''}`,
  paused: (s) => `En pause jusqu’au ${s.pausedUntil ? formatLongDay(new Date(s.pausedUntil)) : 'mois prochain'}.`,
}
