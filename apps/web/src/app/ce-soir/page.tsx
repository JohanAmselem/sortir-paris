import Link from 'next/link'
import { AgendaView, loadAgenda, mergeParams, type SearchParams } from '@/components/agenda/agenda-view'
import { SoonNearMe } from '@/components/home/soon-near-me'
import { withoutCinema } from '@/lib/agenda-view'
import { isDeepNight, parisParts } from '@/lib/paris-time'
import { listingMetadata } from '@/lib/seo'

type Props = { searchParams: Promise<SearchParams> }

export async function generateMetadata({ searchParams }: Props) {
  return listingMetadata(
    '/ce-soir',
    'Que faire à Paris ce soir ? Concerts, spectacles, sorties',
    'Ce qui se passe ce soir à Paris, créneau par créneau : concerts, théâtre, spectacles, soirées et sorties gratuites, mis à jour en continu.',
    await searchParams
  )
}

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']

/**
 * De minuit à 4 h, la page parle de cette nuit : ce qui est encore ouvert, puis le soir qui vient
 * (SOR-002). Une nuit où rien n'est ouvert montre directement ce soir.
 */
async function nightMode(sp: SearchParams): Promise<{ when: 'tonight' | 'night' | 'evening'; both: boolean }> {
  if (!isDeepNight()) return { when: 'tonight', both: false }
  const night = await loadAgenda(withoutCinema(mergeParams(sp, { when: 'night' })).toString())
  if (!night.total) return { when: 'evening', both: false }
  return { when: sp.when === 'evening' ? 'evening' : 'night', both: true }
}

export default async function CeSoirPage({ searchParams }: Props) {
  const sp = await searchParams
  const { when, both } = await nightMode(sp)
  const today = DAYS[parisParts(new Date()).weekday]
  const tab = 't-small inline-flex h-11 items-center rounded-full border px-4 font-semibold'
  const on = 'border-ink bg-ink text-paper'
  const off = 'border-border-strong text-ink hover:border-ink'
  return (
    <AgendaView
      params={mergeParams(sp, { when })}
      title={when === 'night' ? 'Cette nuit' : 'Ce soir'}
      intro={when === 'night' ? 'Ce qui est encore ouvert à Paris, jusqu’au petit matin.' : 'Tout ce qui commence ce soir à Paris, du premier verre au dernier set, créneau par créneau.'}
      showCalendar={false}
      groupBy="slot"
      juno
      emptyActions={[
        { href: '/agenda?when=tomorrow', label: 'Et demain ?' },
        { href: '/ce-week-end', label: 'Ce week-end' },
      ]}
    >
      {both && (
        <nav aria-label="Quand ?" className="mt-4 flex flex-wrap gap-2">
          <Link href="/ce-soir" aria-current={when === 'night' ? 'page' : undefined} className={`${tab} ${when === 'night' ? on : off}`}>
            Cette nuit
          </Link>
          <Link href="/ce-soir?when=evening" aria-current={when === 'evening' ? 'page' : undefined} className={`${tab} ${when === 'evening' ? on : off}`}>
            Ce soir, {today}
          </Link>
        </nav>
      )}
      <SoonNearMe className="mt-4" />
    </AgendaView>
  )
}
