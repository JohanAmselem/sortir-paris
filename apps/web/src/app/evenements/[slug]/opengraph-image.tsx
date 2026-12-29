import { ImageResponse } from 'next/og'
import { getEventBySlug } from '@/lib/events/detail'
import { lastingWhen } from '@/lib/share-text'
import { formatPrice } from '@/lib/format'
import { SITE_URL } from '@/lib/site'

export const alt = 'Paname Club : fiche de sortie'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const revalidate = 3600

const INK = '#1c1730'
const PAPER = '#f7f5ef'
const VIOLET = '#a78bfa'

export default async function OGImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const e = await getEventBySlug(slug).catch(() => null)

  const title = e?.shortTitle ?? e?.title ?? 'Que faire à Paris ce soir ?'
  // L'image reste des semaines dans une conversation : la date en entier, jamais « Ce soir ».
  const when = e ? lastingWhen(e) : ''
  const where = e?.venue ? `${e.venue.name}${e.venue.arrondissement ? ` · ${e.venue.arrondissement}` : ''}` : ''
  const price = e ? formatPrice(e) : null

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: INK, color: PAPER }}>
        {e?.imageUrl && (
          <img src={e.imageUrl} alt="" width={460} height={630} style={{ width: 460, height: 630, objectFit: 'cover' }} />
        )}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 56 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <img src={`${SITE_URL}/brand/logo-mark-light.svg`} alt="" width={58} height={60} />
            <img src={`${SITE_URL}/brand/logo-wordmark-light.svg`} alt="" width={262} height={27} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {when && <div style={{ fontSize: 30, color: VIOLET, fontWeight: 700 }}>{when}</div>}
            <div style={{ fontSize: title.length > 60 ? 50 : 64, fontWeight: 800, lineHeight: 1.02, marginTop: 12 }}>
              {title.length > 110 ? title.slice(0, 107) + '…' : title}
            </div>
            <div style={{ display: 'flex', gap: 24, marginTop: 24, fontSize: 28, color: '#f7f5efcc' }}>
              {where && <span>{where}</span>}
              {price && price.tone !== 'unknown' && <span style={{ color: price.tone === 'free' ? '#7ee2b8' : PAPER }}>{price.label}</span>}
            </div>
          </div>
        </div>
      </div>
    ),
    size
  )
}
