'use client'

import { useState } from 'react'
import { CalendarPlus, Loader2 } from 'lucide-react'
import type { CalendarResponse } from '@/lib/api-v2/contract'
import { cn } from '@/lib/utils'

const btn = 't-body inline-flex h-12 items-center justify-center gap-2 rounded-full border border-border-strong px-5 font-semibold text-ink transition-colors hover:border-ink disabled:opacity-60'

/** « Mes sorties » suivies par l'agenda du téléphone : l'adresse n'est créée qu'à la demande. */
export function CalendarLink({ className }: { className?: string }) {
  const [links, setLinks] = useState<CalendarResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const load = async (method: 'GET' | 'DELETE') => {
    setBusy(true)
    setNote(null)
    try {
      const res = await fetch('/api/v2/calendar', { method, cache: 'no-store' })
      if (!res.ok) throw new Error()
      setLinks((await res.json()) as CalendarResponse)
      if (method === 'DELETE') setNote('Nouvelle adresse créée : l’ancienne ne marche plus, ajoute celle-ci.')
    } catch {
      setNote('L’adresse n’a pas pu être créée. Réessaie dans un instant.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={className}>
      <p className="t-body text-text-secondary">Ce que tu gardes apparaît dans ton agenda, et se met à jour tout seul.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {!links ? (
          <button type="button" disabled={busy} onClick={() => load('GET')} className={btn}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CalendarPlus className="h-4 w-4" aria-hidden />}
            Relier mon agenda
          </button>
        ) : (
          <>
            <a href={links.webcalUrl} className={cn(btn, 'border-ink bg-ink text-paper hover:bg-ink-soft')}>
              Apple ou Outlook
            </a>
            <a href={links.googleUrl} target="_blank" rel="noopener noreferrer" className={btn}>
              Google Agenda
            </a>
          </>
        )}
      </div>
      {links && (
        <p className="t-small mt-3 text-text-muted">
          Cette adresse est personnelle : ne la partage pas.{' '}
          <button type="button" disabled={busy} onClick={() => load('DELETE')} className="min-h-11 font-semibold text-text-secondary underline underline-offset-2 hover:text-ink">
            En créer une autre
          </button>
        </p>
      )}
      {note && (
        <p className="t-small mt-2 text-text-secondary" role="status">
          {note}
        </p>
      )}
    </div>
  )
}
