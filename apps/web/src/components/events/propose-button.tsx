'use client'

import { useId, useRef, useState } from 'react'
import { Check, Loader2, Send, X } from 'lucide-react'
import { compterPartage } from '@/components/layout/page-counter'
import { track } from '@/lib/analytics'
import type { InviteResponse, PollResponse } from '@/lib/api-v2/contract'
import { deviceKey } from '@/lib/device-key'
import { proposeItem, type ProposeItem } from '@/lib/propose'
import { cn } from '@/lib/utils'
import { useDayChoice } from './day-choice'
import { useSavedIds } from './saved-ids'

const COPIED = 'Texte copié : colle-le dans ta conversation. '

/**
 * « Proposer à des amis » (PAR-003, FIC-006) : une à trois sorties, un lien, sans compte.
 * Le lien n'est créé qu'au moment d'envoyer ou de copier.
 */
export function ProposeButton({ items, disabled, className, tone = 'line' }: { items: ProposeItem[]; disabled?: boolean; className?: string; tone?: 'line' | 'accent' }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const { member } = useSavedIds()
  const [off, setOff] = useState<string[]>([])
  const [busy, setBusy] = useState<'send' | 'copy' | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const made = useRef(new Map<string, string>())
  const picked = items.filter((i) => !off.includes(i.id))
  const answers = member ? 'Les réponses arrivent dans Mes sorties.' : 'Les réponses s’affichent sur le lien.'

  /** Le message à envoyer ; le même lien si on redemande les mêmes sorties. */
  const message = async (): Promise<string> => {
    const ids = picked.map((i) => i.id)
    const dates = Object.fromEntries(picked.flatMap((i) => (i.at ? [[i.id, i.at]] : [])))
    const key = picked.map((i) => i.id + (i.at ?? '')).sort().join()
    const known = made.current.get(key)
    if (known) return known
    // Une sortie à date unique : l'invitation simple. Une séance parmi d'autres : le lien garde le jour.
    const one = ids.length === 1 && !dates[ids[0]]
    const res = await fetch(one ? '/api/v2/invites' : '/api/v2/polls', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(one ? { eventId: ids[0] } : { eventIds: ids, dates }), device: deviceKey() }),
    })
    const data = (await res.json().catch(() => ({}))) as Partial<InviteResponse & PollResponse> & { error?: string }
    if (!res.ok || !data.message) throw new Error(data.error ?? 'Le lien n’a pas pu être créé. Réessaie.')
    made.current.set(key, data.message)
    track('invite_poll', { choices: ids.length })
    return data.message
  }

  const copy = async (text: Promise<string>) => {
    try {
      // Safari n'autorise la copie qu'au moment du geste : on lui confie le texte à venir.
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })])
      } else await navigator.clipboard.writeText(await text)
      setNote(COPIED + answers)
    } catch {
      // Copie refusée par le navigateur : le texte s'affiche, prêt à être sélectionné.
      setNote(await text)
    }
  }

  const go = async (how: 'send' | 'copy') => {
    compterPartage('amis')
    setBusy(how)
    setNote(null)
    try {
      const text = message()
      if (how === 'copy' || typeof navigator.share !== 'function') await copy(text)
      else {
        const t = await text
        await navigator.share({ text: t }).catch((err: Error) => (err.name === 'AbortError' ? undefined : copy(Promise.resolve(t))))
      }
    } catch (err) {
      setNote(err instanceof TypeError ? 'Connexion perdue. Réessaie dans un instant.' : (err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={cn('min-w-0', className)}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setOff([])
          setNote(null)
          dialog.current?.showModal()
        }}
        className={cn(
          't-body inline-flex h-12 w-full items-center justify-center gap-2 rounded-full px-6 disabled:opacity-60',
          tone === 'accent' ? 'bg-accent-soft font-bold text-accent hover:bg-accent/25 sm:w-auto' : 'border border-border-strong bg-surface font-semibold text-ink transition-colors hover:border-ink'
        )}
      >
        <Send className="h-4 w-4" aria-hidden />
        Proposer à des amis
      </button>

      <dialog
        ref={dialog}
        aria-labelledby={title}
        // Toucher à côté ferme, comme partout.
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[90dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border border-border-strong bg-surface p-0 text-ink backdrop:bg-black/70 md:inset-0 md:m-auto md:h-fit md:max-w-[520px] md:rounded-3xl"
      >
        <div className="px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-5">
          <div className="flex items-center justify-between gap-3">
            <h2 id={title} className="t-title2">
              Proposer à des amis
            </h2>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Fermer" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-text-secondary hover:bg-surface-hover hover:text-ink">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <ul className="mt-1">
            {items.map((i) => {
              const on = !off.includes(i.id)
              const row = (
                <>
                  {i.time && <span className="t-body w-[68px] shrink-0 font-bold text-accent">{i.time}</span>}
                  <span className="min-w-0 flex-1">
                    <span className="t-body line-clamp-2 font-semibold text-ink">{i.title}</span>
                    {i.line && <span className="t-small block text-text-secondary">{i.line}</span>}
                  </span>
                </>
              )
              return (
                <li key={i.id} className="border-b border-border">
                  {items.length === 1 ? (
                    <div className="flex min-h-16 items-center gap-2 py-3">{row}</div>
                  ) : (
                    <label className={cn('flex min-h-16 cursor-pointer items-center gap-2 py-3', !on && 'opacity-50')}>
                      <input
                        type="checkbox"
                        className="peer sr-only"
                        checked={on}
                        // Une sortie au moins reste cochée.
                        disabled={on && picked.length === 1}
                        onChange={() => {
                          setNote(null)
                          setOff((o) => (on ? [...o, i.id] : o.filter((x) => x !== i.id)))
                        }}
                      />
                      {row}
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-accent peer-focus-visible:outline-2 peer-focus-visible:outline-accent" aria-hidden>
                        {on && <Check className="h-5 w-5" />}
                      </span>
                    </label>
                  )}
                </li>
              )
            })}
          </ul>
          <p className="t-small mt-3 text-text-secondary">Le lien marche sans compte. Tes amis répondent avec un prénom. Tout s’efface 30 jours après la sortie.</p>
          <button
            type="button"
            onClick={() => go('send')}
            disabled={!!busy}
            className="t-body mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink font-bold text-paper hover:bg-ink-soft disabled:opacity-60"
          >
            {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            Envoyer le lien
          </button>
          <button type="button" onClick={() => go('copy')} disabled={!!busy} className="t-small mt-1 flex min-h-11 w-full items-center justify-center font-semibold text-accent hover:underline disabled:opacity-60">
            {busy === 'copy' ? 'Un instant…' : 'Copier le texte'}
          </button>
          <p role="status" className={cn('t-small whitespace-pre-line break-words text-center text-text-secondary', note && 'mt-1')}>
            {note}
          </p>
        </div>
      </dialog>
    </div>
  )
}

/** Le bouton d'une fiche : la sortie, au jour choisi juste au-dessus (FIC-002). */
export function ProposeEvent({ event, nowIso, className }: { event: Parameters<typeof proposeItem>[0]; nowIso: string; className?: string }) {
  const at = useDayChoice().at
  const shown = at ? { ...event, startDate: at, timeKnown: true, session: { minutes: null } } : event
  return <ProposeButton items={[proposeItem(shown, new Date(nowIso))]} className={className} />
}
