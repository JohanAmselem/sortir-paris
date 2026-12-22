'use client'

import { useEffect, useState } from 'react'
import type { InviteAnswer, InviteReply } from '@/lib/api-v2/contract'
import { cn } from '@/lib/utils'

const ANSWERS: Array<{ value: InviteAnswer; label: string }> = [
  { value: 'yes', label: 'Je viens' },
  { value: 'maybe', label: 'Peut-être' },
  { value: 'no', label: 'Pas cette fois' },
]
const LISTS: Array<{ value: InviteAnswer; label: string }> = [
  { value: 'yes', label: 'Viennent' },
  { value: 'maybe', label: 'Peut-être' },
  { value: 'no', label: 'Ne viennent pas' },
]

interface Mine {
  key: string
  name: string
  answer: InviteAnswer | null
}

/** La clé reste sur cet appareil : elle permet de changer d'avis sans compte. */
function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function ReplyForm({ token, initial, closed, hostName }: { token: string; initial: InviteReply[]; closed: boolean; hostName: string }) {
  const [replies, setReplies] = useState(initial)
  const [mine, setMine] = useState<Mine>({ key: '', name: '', answer: null })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const storage = `paname:on-y-va:${token}`

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storage) ?? 'null') as Mine | null
      if (saved?.key) setMine(saved)
    } catch {}
  }, [storage])

  const answer = async (value: InviteAnswer) => {
    const name = mine.name.trim()
    if (!name) {
      setNote({ ok: false, text: 'Écris ton prénom, puis choisis ta réponse.' })
      document.getElementById('prenom')?.focus()
      return
    }
    setBusy(true)
    setNote(null)
    const key = mine.key || newKey()
    try {
      const res = await fetch(`/api/v2/invites/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, name, answer: value }) })
      const data = (await res.json().catch(() => ({}))) as { replies?: InviteReply[]; error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Ta réponse n’est pas partie. Réessaie.')
      const next = { key, name, answer: value }
      setMine(next)
      setReplies(data.replies ?? [])
      setNote({ ok: true, text: `C’est noté, ${hostName} verra ta réponse.` })
      try {
        window.localStorage.setItem(storage, JSON.stringify(next))
      } catch {}
    } catch (err) {
      setNote({ ok: false, text: err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      {!closed && (
        <div>
          <label htmlFor="prenom" className="t-body font-semibold text-ink">
            Ton prénom
          </label>
          <input
            id="prenom"
            type="text"
            autoComplete="given-name"
            maxLength={40}
            value={mine.name}
            onChange={(e) => setMine((m) => ({ ...m, name: e.target.value }))}
            className="t-body mt-2 h-12 w-full rounded-xl border border-border-strong bg-field px-4 text-ink focus:border-accent focus:outline-none"
          />
          <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Ta réponse">
            {ANSWERS.map((a) => (
              <button
                key={a.value}
                type="button"
                disabled={busy}
                aria-pressed={mine.answer === a.value}
                onClick={() => answer(a.value)}
                className={cn(
                  't-small min-h-12 rounded-xl border px-2 font-semibold transition-colors disabled:opacity-60',
                  mine.answer === a.value ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink'
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
          <p className={cn('t-small mt-2 min-h-5', note?.ok === false ? 'text-error' : 'text-text-secondary')} role={note?.ok === false ? 'alert' : 'status'}>
            {note?.text ?? 'Toute personne qui a ce lien voit les prénoms. Ils sont effacés 30 jours après la sortie.'}
          </p>
        </div>
      )}
      <Replies replies={replies} />
    </div>
  )
}

function Replies({ replies }: { replies: InviteReply[] }) {
  if (!replies.length) return <p className="t-body text-text-secondary">Personne n’a encore répondu.</p>
  return (
    <dl className="divide-y divide-border rounded-2xl border border-border bg-surface px-4">
      {LISTS.map((l) => {
        const names = replies.filter((r) => r.answer === l.value).map((r) => r.name)
        return names.length ? (
          <div key={l.value} className="py-3">
            <dt className="t-small text-text-muted">
              {l.label} · {names.length}
            </dt>
            <dd className="t-body mt-0.5 break-words font-semibold text-ink">{names.join(', ')}</dd>
          </div>
        ) : null
      })}
    </dl>
  )
}
