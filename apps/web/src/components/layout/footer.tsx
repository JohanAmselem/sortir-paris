import Link from 'next/link'
import { CATEGORY_BY_SLUG } from '@/lib/events/taxonomy'
import { monthTitle } from '@/lib/agenda-view'
import { nextMonthKeys } from '@/lib/paris-time'

const CATEGORIES = ['concerts', 'theatre', 'spectacles', 'expos', 'soirees'] as const

const SITE = [
  { href: '/newsletter', label: 'La lettre' },
  { href: '/alertes-concerts', label: 'Alertes concerts' },
  { href: '/confidentialite', label: 'Confidentialité' },
  { href: '/mentions-legales', label: 'Mentions légales' },
]

/** Pied de page : deux lignes de liens, rien d'autre. */
export function Footer() {
  const now = new Date()
  const explore = [
    ...CATEGORIES.map((slug) => ({ href: `/categories/${slug}`, label: CATEGORY_BY_SLUG[slug].plural })),
    { href: '/lieux', label: 'Lieux' },
    { href: '/agenda', label: 'Agenda' },
    ...nextMonthKeys(4, now)
      .slice(1)
      .map((m) => ({ href: `/agenda/${m}`, label: monthTitle(m, now) })),
  ]

  return (
    <footer className="mt-4 border-t border-border">
      <div className="mx-auto max-w-7xl px-4 pb-24 pt-5 md:pb-8">
        <FooterLinks label="Explorer" links={explore} className="text-text-secondary" />
        <FooterLinks label="Paname Club" links={SITE} className="text-text-muted">
          <li>
            <a href="mailto:contact@panameclub.fr" className="inline-flex min-h-11 items-center hover:text-ink">
              Contact
            </a>
          </li>
        </FooterLinks>
        <p className="t-small mt-2 text-text-muted">© {now.getFullYear()} Paname Club · Horaires et prix à vérifier auprès du lieu.</p>
      </div>
    </footer>
  )
}

function FooterLinks({ label, links, className, children }: { label: string; links: Array<{ href: string; label: string }>; className: string; children?: React.ReactNode }) {
  return (
    <nav aria-label={label}>
      <ul className={`t-small flex flex-wrap gap-x-5 ${className}`}>
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="inline-flex min-h-11 items-center transition-colors hover:text-ink">
              {l.label}
            </Link>
          </li>
        ))}
        {children}
      </ul>
    </nav>
  )
}
