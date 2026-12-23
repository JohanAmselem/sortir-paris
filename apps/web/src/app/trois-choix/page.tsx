import type { Metadata } from 'next'
import { EveningPlanner } from '@/components/evening/evening-planner'

export const metadata: Metadata = {
  title: 'Trois choix pour ce soir à Paris',
  description: 'Dis d’où tu pars, ton budget et l’heure à laquelle tu veux rentrer : trois sorties différentes pour ce soir à Paris. Gratuit, sans inscription.',
  alternates: { canonical: '/trois-choix' },
}

export default function TroisChoixPage() {
  return (
    <div className="mx-auto max-w-4xl px-4 pb-16 pt-6 md:pt-12">
      <h1 className="t-display text-ink">Trois choix pour ce soir</h1>
      <p className="t-body mt-2 max-w-xl text-text-secondary">Dis d’où tu pars, ton budget et quand tu veux rentrer. On te propose trois sorties différentes.</p>
      <EveningPlanner />
    </div>
  )
}
