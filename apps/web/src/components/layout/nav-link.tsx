'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { Suspense, type ComponentProps } from 'react'
import { useSitePath } from '@/lib/use-site-path'
import { listHref, mapHref } from '@/lib/map-link'

type Props = Omit<ComponentProps<typeof Link>, 'href'> & { href: string }

/** Lien de navigation : « Carte » et « Agenda » se passent le jour et les filtres en cours. */
export function NavLink(props: Props) {
  if (props.href !== '/carte' && props.href !== '/agenda') return <Link {...props} />
  // Les pages prêtes d'avance n'ont pas d'adresse complète : le lien simple d'abord, le bon ensuite.
  return (
    <Suspense fallback={<Link {...props} />}>
      <ContextLink {...props} />
    </Suspense>
  )
}

function ContextLink({ href, ...props }: Props) {
  const pathname = useSitePath()
  const search = useSearchParams()
  const to = href === '/carte' ? mapHref(pathname, search) : pathname === '/carte' ? listHref(search) : href
  return <Link href={to} {...props} />
}
