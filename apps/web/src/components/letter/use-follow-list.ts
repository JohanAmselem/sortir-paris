'use client'

import { useState } from 'react'
import { followId, type LetterFollow } from '@/lib/letter/followed'

/** Enregistre un ajout ou un retrait ; une erreur porte le texte à montrer. */
export interface FollowStore {
  add: (f: LetterFollow) => Promise<Partial<LetterFollow> | void>
  remove: (f: LetterFollow) => Promise<unknown>
}

const call = async (url: string, method: string, body: unknown) => {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string; follow?: LetterFollow }
  if (!res.ok) throw new Error(data.error ?? 'Rien n’a changé. Réessaie dans un instant.')
  return data
}

/** Un membre n'a qu'une liste : celle de « Mes artistes » et de ses lieux suivis. */
export const memberFollowStore: FollowStore = {
  add: async (f) => ({ row: (await call('/api/follows', 'POST', f.kind === 'venue' ? { kind: 'venue', venueId: f.id } : { kind: 'artist', term: f.id, label: f.label })).id }),
  remove: (f) => call('/api/follows', 'DELETE', f.row ? { id: f.row } : f.kind === 'venue' ? { kind: 'venue', venueId: f.id } : { kind: 'artist', term: f.id }),
}

/** Par le lien reçu dans la lettre, sans mot de passe. */
export const tokenFollowStore = (token: string): FollowStore => ({
  add: async (f) => (await call('/api/newsletter/manage', 'POST', { token, action: 'follow', follow: f.kind === 'venue' ? { kind: 'venue', id: f.id } : { kind: 'artist', name: f.label } })).follow,
  remove: (f) => call('/api/newsletter/manage', 'POST', { token, action: 'unfollow', follow: { kind: f.kind, id: f.id } }),
})

/** La liste change tout de suite à l'écran ; si l'enregistrement rate, elle revient et le dit. */
export function useFollowList(initial: LetterFollow[], store?: FollowStore | null) {
  const [list, setList] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const without = (f: LetterFollow) => (l: LetterFollow[]) => l.filter((x) => followId(x) !== followId(f))

  const fail = (err: unknown) => setError(err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message)
  const add = async (f: LetterFollow) => {
    if (list.some((x) => followId(x) === followId(f))) return
    setError(null)
    setList((l) => [...l, f])
    if (!store) return
    try {
      const saved = await store.add(f)
      // Deux fiches d'un même lieu n'en font qu'une : la base répond avec la bonne.
      if (saved) setList((l) => l.map((x) => (followId(x) === followId(f) ? { ...x, ...saved } : x)))
    } catch (err) {
      setList(without(f))
      fail(err)
    }
  }
  const remove = async (f: LetterFollow) => {
    setError(null)
    setList(without(f))
    if (!store) return
    try {
      await store.remove(f)
    } catch (err) {
      setList((l) => (l.some((x) => followId(x) === followId(f)) ? l : [...l, f]))
      fail(err)
    }
  }
  return { list, setList, add, remove, error }
}
