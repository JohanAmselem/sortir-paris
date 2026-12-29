/** Une ligne de la fiche : quand, où, prix. */
export function Fact({
  icon,
  term,
  primary,
  secondary,
  live = false,
  last = false,
  children,
}: {
  icon: React.ReactNode
  term: string
  primary: React.ReactNode
  secondary?: string | null
  /** Annonce le changement aux lecteurs d'écran (choix d'un jour). */
  live?: boolean
  last?: boolean
  children?: React.ReactNode
}) {
  return (
    <div className={`grid grid-cols-[24px_1fr_auto] items-center gap-3 py-3 ${last ? '' : 'border-b border-border'}`}>
      <span className="text-text-muted">{icon}</span>
      <p className="min-w-0" aria-live={live ? 'polite' : undefined}>
        <span className="sr-only">{term} : </span>
        <span className="t-body block font-bold text-ink">{primary}</span>
        {secondary && <span className="t-small block text-text-muted">{secondary}</span>}
      </p>
      <div className="shrink-0">{children}</div>
    </div>
  )
}
