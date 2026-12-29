/** Position d'une adresse corrigée (service public de l'IGN). Seule l'adresse du lieu part. */
import 'server-only'

export async function locate(address: string, zip: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const url = new URL('https://data.geopf.fr/geocodage/search')
    url.search = new URLSearchParams({ q: address, postcode: zip, limit: '1' }).toString()
    const res = await fetch(url, { signal: AbortSignal.timeout(4000), cache: 'no-store' })
    if (!res.ok) return null
    const body = (await res.json()) as { features?: Array<{ geometry?: { coordinates?: [number, number] }; properties?: { score?: number; type?: string } }> }
    const hit = body.features?.[0]
    const [lng, lat] = hit?.geometry?.coordinates ?? []
    // Un numéro ou une rue, bien reconnu ; une ville entière placerait le lieu n'importe où.
    if (lat == null || lng == null || (hit?.properties?.score ?? 0) < 0.6 || hit?.properties?.type === 'municipality') return null
    return { lat, lng }
  } catch {
    return null
  }
}
