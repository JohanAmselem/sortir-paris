'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { EventCard } from '@/components/events/event-card'
import { leaders, tallyPoll } from '@/lib/poll-tally'
import { newReplyKey } from './reply-key'
import type { InviteAnswer, PollReply } from '@/lib/api-v2/contract'
import type { CardEvent } from '@/lib/events/types'
import { cn } from '@/lib/utils'

const ANSWERS: Array<{ value: InviteAnswer; label: string }> = [
  { value: 'yes', label: 'Oui' },
  { value: 'maybe', label: 'Possible' },
  { value: 'no', label: 'Non' },
]

interface Mine {
  key: string
  name: string
  answers: Record<string, InviteAnswer>
}

/** Deux ou trois sorties : oui, possible ou non pour chacune, puis on envoie. */
export function PollForm({ token, events, initial, hostName, nowIso, past }: { token: string; events: CardEvent[]; initial: PollReply[]; hostName: string; nowIso: string; past: string[] }) {
  const [replies, setReplies] = useState(initial)
  const [mine, setMine] = useState<Mine>({ key: '', name: '', answers: {} })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const storage = `paname:on-y-va:${token}`
  const now = new Date(nowIso)
  const open = events.filter((e) => !past.includes(e.id))
  const tally = tallyPoll(
    open.map((e) => e.id),
    replies
  )
  const lead = leaders(tally)

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storage) ?? 'null') as Mine | null
      if (saved?.key && saved.answers) setMine(saved)
    } catch {}
  }, [storage])

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    const name = mine.name.trim()
    if (!name) {
      setNote({ ok: false, text: 'Écris ton prénom.' })
      document.getElementById('prenom')?.focus()
      return
    }
    if (open.some((x) => !mine.answers[x.id])) return setNote({ ok: false, text: 'Réponds pour chaque sortie.' })
    setBusy(true)
    setNote(null)
    const next = { ...mine, name, key: mine.key || newReplyKey() }
    try {
      const res = await fetch(`/api/v2/polls/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) })
      const data = (await res.json().catch(() => ({}))) as { replies?: PollReply[]; error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Ta réponse n’est pas partie. Réessaie.')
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
    <form onSubmit={send}>
      <ul className="space-y-3">
        {events.map((e) => {
          const t = tally.find((x) => x.id === e.id)
          const closed = past.includes(e.id)
          return (
            <li key={e.id} className="rounded-2xl border border-border bg-surface px-3 pb-3">
              <EventCard event={e} variant="row" now={now} showSave={false} />
              {(lead.first === e.id || lead.second === e.id) && (
                <p className={cn('t-micro mb-2 inline-flex rounded-md px-2 py-1', lead.first === e.id ? 'bg-accent-soft text-accent' : 'bg-surface-hover text-text-secondary')}>
                  {lead.first === e.id ? 'En tête' : 'En réserve'}
                </p>
              )}
              {closed ? (
                <p className="t-small text-text-muted">Cette sortie est passée.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2" role="group" aria-label={`Ta réponse pour ${e.title}`}>
                  {ANSWERS.map((a) => (
                    <button
                      key={a.value}
                      type="button"
                      aria-pressed={mine.answers[e.id] === a.value}
                      onClick={() => setMine((m) => ({ ...m, answers: { ...m.answers, [e.id]: a.value } }))}
                      className={cn(
                        't-small min-h-11 rounded-xl border px-2 font-semibold transition-colors',
                        mine.answers[e.id] === a.value ? 'border-ink bg-ink text-paper' : 'border-border-strong text-ink hover:border-ink'
                      )}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              )}
              {t && t.yes.length + t.maybe.length + t.no.length > 0 && (
                <p className="t-small mt-2 break-words text-text-secondary">
                  {[t.yes.length && `Oui : ${t.yes.join(', ')}`, t.maybe.length && `Possible : ${t.maybe.join(', ')}`, t.no.length && `Non : ${t.no.join(', ')}`].filter(Boolean).join(' · ')}
                </p>
              )}
            </li>
          )
        })}
      </ul>
      {open.length > 0 && (
        <div className="mt-6">
          <label htmlFor="prenom" className="t-body font-semibold text-ink">
            Ton prénom
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="prenom"
              type="text"
              autoComplete="given-name"
              maxLength={40}
              value={mine.name}
              onChange={(e) => setMine((m) => ({ ...m, name: e.target.value }))}
              className="t-body h-12 min-w-0 flex-1 rounded-xl border border-border-strong bg-field px-4 text-ink focus:border-accent focus:outline-none"
            />
            <button type="submit" disabled={busy} className="t-body inline-flex h-12 shrink-0 items-center gap-2 rounded-xl bg-ink px-5 font-bold text-paper hover:bg-ink-soft disabled:opacity-60">
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Envoyer
            </button>
          </div>
          <p className={cn('t-small mt-2 min-h-5', note?.ok === false ? 'text-error' : 'text-text-secondary')} role={note?.ok === false ? 'alert' : 'status'}>
            {note?.text ?? 'Toute personne qui a ce lien voit les prénoms. Ils sont effacés 30 jours après la dernière sortie.'}
          </p>
        </div>
      )}
    </form>
  )
}
