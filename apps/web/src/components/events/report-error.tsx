'use client'

import { useState } from 'react'
import { deviceKey } from '@/lib/device-key'
import { REPORT_KINDS, REPORT_LABEL, type ReportKind } from '@/lib/reports'
import { cn } from '@/lib/utils'

/** « Une erreur sur cette fiche ? » : un geste, sans compte, sans texte (IDE-005). */
export function ReportError({ eventId, className }: { eventId: string; className?: string }) {
  const [busy, setBusy] = useState<ReportKind | null>(null)
  const [sent, setSent] = useState<ReportKind[]>([])
  const [error, setError] = useState<string | null>(null)

  const report = async (kind: ReportKind) => {
    setBusy(kind)
    setError(null)
    try {
      const res = await fetch('/api/signaler', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: eventId, kind, device: deviceKey() }) })
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Le signalement n’est pas parti. Réessaie.')
      setSent((s) => [...s, kind])
    } catch (err) {
      setError(err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="erreur-titre" className={cn('rounded-2xl border border-border bg-surface p-4', className)}>
      <h2 id="erreur-titre" className="t-body font-bold text-ink">
        Une erreur sur cette fiche&nbsp;?
      </h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {REPORT_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={sent.includes(k)}
            disabled={busy !== null || sent.includes(k)}
            onClick={() => report(k)}
            className={cn('t-small inline-flex h-11 items-center rounded-full border px-4 font-semibold transition-colors', sent.includes(k) ? 'border-accent bg-accent-soft text-accent' : 'border-border-strong text-ink hover:border-ink')}
          >
            {REPORT_LABEL[k]}
          </button>
        ))}
      </div>
      <p className={cn('t-small mt-3', error ? 'text-error' : 'text-text-secondary')} role="status">
        {error ?? (sent.length ? 'Merci, c’est noté. On vérifie à la source avant de corriger.' : 'Un geste suffit, sans compte. On vérifie à la source avant de corriger.')}
      </p>
    </section>
  )
}
