'use client'

import Link from 'next/link'
import { useState } from 'react'
import { X } from 'lucide-react'
import type { SavedSearch } from '@/lib/api-v2/contract'

export function SavedSearches({ initial }: { initial: SavedSearch[] }) {
  const [list, setList] = useState(initial)
  const [error, setError] = useState(false)

  const remove = async (s: SavedSearch) => {
    const before = list
    setError(false)
    setList((l) => l.filter((x) => x.id !== s.id))
    const res = await fetch(`/api/v2/searches?id=${s.id}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok && res?.status !== 404) {
      setList(before)
      setError(true)
    }
  }

  if (!list.length) {
    return (
      <p className="t-body mt-2 text-text-secondary">
        Aucune pour l’instant. Dans l’<Link href="/agenda" className="font-semibold text-accent underline underline-offset-2">agenda</Link>, cherche « jazz » ou filtre les prix, puis touche « M’alerter des nouveautés ».
      </p>
    )
  }
  return (
    <>
      <ul className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
        {list.map((s) => (
          <li key={s.id} className="flex min-h-14 items-center gap-2 pl-4 pr-2">
            <Link href={`/agenda?${s.params}`} className="t-body min-w-0 flex-1 break-words py-3 font-semibold text-ink hover:text-accent">
              {s.label}
            </Link>
            <button type="button" onClick={() => remove(s)} aria-label={`Ne plus suivre : ${s.label}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-muted hover:bg-surface-hover hover:text-ink">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="t-small mt-2 text-error">
          La recherche n’a pas pu être retirée. Réessaie.
        </p>
      )}
    </>
  )
}
