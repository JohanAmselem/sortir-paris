'use client'

import { useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import type { InviteResponse } from '@/lib/api-v2/contract'
import { cn } from '@/lib/utils'

/** « On y va ? » : un lien à envoyer à ses amis, qui répondent sans compte. */
export function InviteButton({ eventId, className }: { eventId: string; className?: string }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [invite, setInvite] = useState<InviteResponse | null>(null)

  const share = async (i: InviteResponse) => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: i.message })
        return
      } catch (err) {
        if ((err as Error).name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(i.message)
      setNote('Message copié : colle-le dans ta conversation. Les réponses arrivent dans Mes sorties.')
    } catch {
      setNote(i.message)
    }
  }

  const go = async () => {
    setNote(null)
    if (invite) return share(invite)
    setBusy(true)
    try {
      const res = await fetch('/api/v2/invites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventId }) })
      if (res.status === 401) {
        window.location.href = '/login?next=' + encodeURIComponent(window.location.pathname)
        return
      }
      const data = (await res.json().catch(() => ({}))) as InviteResponse & { error?: string }
      if (!res.ok) throw new Error(data.error ?? 'Le lien n’a pas pu être créé. Réessaie.')
      setInvite(data)
      await share(data)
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
        disabled={busy}
        className="t-small inline-flex h-11 items-center justify-center gap-2 rounded-full border border-border-strong bg-surface px-4 font-semibold text-ink transition-colors hover:border-ink disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
        On y va ?
      </button>
      {note && (
        <p className="t-small mt-1.5 break-words text-text-secondary" role="status">
          {note}
        </p>
      )}
    </div>
  )
}
