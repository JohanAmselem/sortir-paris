import Link from 'next/link'
import { Check } from 'lucide-react'
import type { LetterResponse } from '@/lib/api-v2/contract'
import { rhythmLine } from '@/lib/letter/words'
import { cn } from '@/lib/utils'

/** « Tu la reçois une fois par mois. Régler ma lettre » ; `text` remplace la phrase juste après une inscription. */
export function LetterStatusNote({ letter, text, className, ref }: { letter?: LetterResponse | null; text?: string; className?: string; ref?: React.Ref<HTMLParagraphElement> }) {
  return (
    <p ref={ref} tabIndex={-1} role="status" className={cn('t-body flex items-start gap-2 rounded-xl bg-accent-soft p-4 font-semibold text-accent outline-none', className)}>
      <Check className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <span>
        {text ?? (letter?.status === 'paused' ? 'Ta lettre est en pause.' : letter ? rhythmLine(letter.frequency, letter.nextLetter) : '')}
        {letter && (
          <>
            {' '}
            <Link href="/compte/parametres" className="underline underline-offset-2">
              Régler ma lettre
            </Link>
          </>
        )}
      </span>
    </p>
  )
}
