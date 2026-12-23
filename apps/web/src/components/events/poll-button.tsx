'use client'

import { useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import { shareText } from './share-text'
import { track } from '@/lib/analytics'
import { cn } from '@/lib/utils'
import type { PollResponse } from '@/lib/api-v2/contract'

/** « Demander à mes amis » : 2 ou 3 sorties dans un seul lien, réponses sans compte. */
export function PollButton({ eventIds, disabled, className }: { eventIds: string[]; disabled?: boolean; className?: string }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [poll, setPoll] = useState<{ key: string; message: string } | null>(null)
  const key = [...eventIds].sort().join()

  const go = async () => {
    setNote(null)
    if (poll?.key === key) return setNote(await shareText(poll.message))
    setBusy(true)
    try {
      const res = await fetch('/api/v2/polls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventIds }) })
      if (res.status === 401) {
        window.location.href = '/login?next=' + encodeURIComponent(window.location.pathname)
        return
      }
      const data = (await res.json().catch(() => ({}))) as PollResponse & { error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Le lien n’a pas pu être créé. Réessaie.')
      setPoll({ key, message: data.message })
      track('invite_poll', { choices: eventIds.length })
      setNote(await shareText(data.message))
    } catch (err) {
      setNote(err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={cn('min-w-0', className)}>
      <button
        type="button"
        onClick={go}
        disabled={busy || disabled}
        className="t-body inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent-soft px-6 font-bold text-accent hover:bg-accent/25 disabled:opacity-60 sm:w-auto"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
        Demander à mes amis
      </button>
      {note && (
        <p className="t-small mt-2 whitespace-pre-line break-words text-text-secondary" role="status">
          {note}
        </p>
      )}
    </div>
  )
}
