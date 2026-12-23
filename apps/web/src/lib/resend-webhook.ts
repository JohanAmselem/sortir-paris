/** Signature des événements Resend (format Svix). PUR, testé. */
import { createHmac, timingSafeEqual } from 'crypto'

const TOLERANCE_S = 5 * 60

export function verifyResendSignature(raw: string, h: { id: string | null; timestamp: string | null; signature: string | null }, secret: string, now = Date.now()): boolean {
  if (!h.id || !h.timestamp || !h.signature) return false
  const t = Number(h.timestamp)
  if (!Number.isFinite(t) || Math.abs(now / 1000 - t) > TOLERANCE_S) return false
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64')
  if (!key.length) return false
  const expected = createHmac('sha256', key).update(`${h.id}.${h.timestamp}.${raw}`).digest()
  return h.signature.split(' ').some((part) => {
    const [version, value] = part.split(',')
    if (version !== 'v1' || !value) return false
    const got = Buffer.from(value, 'base64')
    return got.length === expected.length && timingSafeEqual(got, expected)
  })
}
