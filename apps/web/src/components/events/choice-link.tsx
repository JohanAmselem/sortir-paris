'use client'

import Link from 'next/link'
import { compterCritere } from '@/components/layout/page-counter'
import type { CritereChange } from '@/lib/api-v2/contract'

/** Une proposition « change un seul critère » : le type de critère est compté, une fois par page sans résultat. */
export function ChoiceLink({ href, change, className, children }: { href: string; change?: CritereChange; className?: string; children: React.ReactNode }) {
  return (
    <Link href={href} rel="nofollow" prefetch={false} className={className} onClick={() => change && compterCritere(change, window.location.search)}>
      {children}
    </Link>
  )
}
