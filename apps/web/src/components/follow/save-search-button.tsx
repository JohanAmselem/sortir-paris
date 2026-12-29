'use client'

import Link from 'next/link'
import { useState } from 'react'
import { BellPlus, BellRing, Loader2 } from 'lucide-react'
import { track } from '@/lib/analytics'
import { loginUrlForSearch } from '@/lib/pending-follow'

/** « M'alerter des nouveautés » : suit la recherche affichée dans l'Agenda. */
export function SaveSearchButton({ params, label }: { params: string; label: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setState('busy')
    setError(null)
    try {
      const res = await fetch('/api/v2/searches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ params }) })
      if (res.status === 401) {
        window.location.href = loginUrlForSearch(window.location.pathname + window.location.search)
        return
      }
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (!res.ok) throw new Error(data.error ?? 'L’alerte n’a pas pu être créée. Réessaie.')
      setState('done')
      track('search_saved')
    } catch (err) {
      setState('idle')
      setError(err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message)
    }
  }

  if (state === 'done') {
    return (
      <p role="status" className="t-small flex min-h-11 flex-wrap items-center gap-x-2 text-text-secondary">
        <BellRing className="h-4 w-4 text-accent" aria-hidden />
        On te prévient dès qu’une nouvelle sortie correspond.
        <Link href="/compte/artistes#recherches" className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
          Mes alertes
        </Link>
      </p>
    )
  }
  return (
    <div>
      <button
        type="button"
        onClick={save}
        disabled={state === 'busy'}
        aria-label={`M’alerter des nouveautés : ${label}`}
        className="t-small inline-flex min-h-11 items-center gap-2 font-semibold text-accent hover:underline disabled:opacity-60"
      >
        {state === 'busy' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <BellPlus className="h-4 w-4" aria-hidden />}
        M’alerter
      </button>
      {error && (
        <p role="alert" className="t-small text-error">
          {error}
        </p>
      )}
    </div>
  )
}
