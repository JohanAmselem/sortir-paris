import { timingSafeEqual } from 'crypto'

/** Bearer CRON_SECRET (Vercel Cron, GitHub Actions), compared in constant time. */
export function cronAuthorized(header: string | null, secret: string | undefined = process.env.CRON_SECRET): boolean {
  if (!secret || !header) return false
  const a = Buffer.from(header)
  const b = Buffer.from(`Bearer ${secret}`)
  return a.length === b.length && timingSafeEqual(a, b)
}
