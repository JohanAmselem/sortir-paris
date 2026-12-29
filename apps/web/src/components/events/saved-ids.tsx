'use client'

import Link from 'next/link'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { dropLocalSaves, readLocalSaves, writeLocalSave } from '@/lib/local-saves'
import { createClient } from '@/lib/supabase/client'

interface SavedIds {
  /** null tant qu'on ne sait pas (chargement). */
  ids: Set<string> | null
  /** Connecté ? null tant qu'on ne sait pas. */
  member: boolean | null
  set: (id: string, saved: boolean) => void
  /** Sans compte : garde dans ce navigateur et le dit. Faux si le navigateur refuse. */
  keepHere: (id: string, saved: boolean) => boolean
}

const Ctx = createContext<SavedIds>({ ids: null, member: null, set: () => {}, keepHere: () => false })

/**
 * Les sorties gardées, lues une fois par page : celles du compte (GET /api/saves), sinon celles
 * de ce navigateur (MES-001). Chaque bouton « Garder » s'affiche dans le bon état, même dans les listes.
 */
export function SavedIdsProvider({ children }: { children: React.ReactNode }) {
  const [ids, setIds] = useState<Set<string> | null>(null)
  const [member, setMember] = useState<boolean | null>(null)
  const [kept, setKept] = useState(0)

  useEffect(() => {
    let cancelled = false
    const local = () => readLocalSaves(window.localStorage)
    createClient()
      .auth.getSession()
      .then(async ({ data }) => {
        if (!cancelled) setMember(Boolean(data.session))
        if (!data.session) {
          if (!cancelled) setIds(new Set(local()))
          return
        }
        // Gardées avant de se connecter : elles rejoignent le compte, puis quittent le navigateur.
        const waiting = local()
        if (waiting.length) {
          const moved = await fetch('/api/saves/reprise', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ eventIds: waiting }) }).catch(() => null)
          if (moved?.ok) {
            dropLocalSaves(window.localStorage, waiting)
            window.dispatchEvent(new Event('pc:gardees-reprises'))
          }
        }
        const res = await fetch('/api/saves', { cache: 'no-store' })
        if (!res.ok) return
        const body = (await res.json()) as { upcoming: Array<{ id: string }>; past: Array<{ id: string }> }
        if (!cancelled) setIds(new Set([...body.upcoming, ...body.past].map((e) => e.id)))
      })
      .catch(() => {
        if (!cancelled) setMember((m) => m ?? false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!kept) return
    const t = setTimeout(() => setKept(0), 7000)
    return () => clearTimeout(t)
  }, [kept])

  const set = useCallback((id: string, saved: boolean) => {
    setIds((prev) => {
      const next = new Set(prev ?? [])
      if (saved) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  const keepHere = useCallback(
    (id: string, saved: boolean) => {
      let ok = false
      try {
        ok = writeLocalSave(window.localStorage, id, saved)
      } catch {
        // Stockage interdit par le navigateur.
      }
      if (ok) set(id, saved)
      setKept((n) => (ok && saved ? n + 1 : 0))
      return ok
    },
    [set]
  )

  const value = useMemo(() => ({ ids, member, set, keepHere }), [ids, member, set, keepHere])
  return (
    <Ctx.Provider value={value}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md">
        {kept > 0 && (
          <p key={kept} className="t-small pointer-events-auto rounded-2xl bg-ink px-4 py-3 text-paper shadow-lg">
            <strong className="font-bold">Gardé sur cet appareil.</strong>{' '}
            <Link href="/mes-sorties" onClick={() => setKept(0)} className="underline underline-offset-2">
              Voir mes sorties
            </Link>
            <br />
            Avec un compte, tu les retrouves partout.
          </p>
        )}
      </div>
    </Ctx.Provider>
  )
}

export const useSavedIds = () => useContext(Ctx)
