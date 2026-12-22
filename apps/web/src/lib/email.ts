/** One e-mail through Resend (fetch, no SDK). Never throws. */
import 'server-only'

export interface EmailMessage {
  from: string
  to: string
  subject: string
  html: string
  text: string
  /** One-click unsubscribe address (RFC 8058): required for anything recurring. */
  unsubscribeUrl?: string
  /** Same key within 24 h = same e-mail: Resend never sends it twice. */
  idempotencyKey?: string
}

/** 'retry': not accepted, safe to try again later with the same key. */
export type EmailResult = { ok: true; id: string | null } | { ok: false; reason: 'not_configured' | 'rejected' | 'retry' }

export async function sendMessage(m: EmailMessage): Promise<EmailResult> {
  const key = process.env.RESEND_API_KEY
  if (!key) return { ok: false, reason: 'not_configured' }
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  if (m.idempotencyKey) headers['Idempotency-Key'] = m.idempotencyKey
  const body = JSON.stringify({
    from: m.from,
    to: [m.to],
    subject: m.subject,
    html: m.html,
    text: m.text,
    ...(m.unsubscribeUrl
      ? { headers: { 'List-Unsubscribe': `<${m.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }
      : {}),
  })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers, body, signal: AbortSignal.timeout(10_000) })
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { id?: string }
        return { ok: true, id: data.id ?? null }
      }
      // 409: this key was already used with another content, so a first e-mail did leave.
      if (res.status === 409 && m.idempotencyKey) return { ok: true, id: null }
      if (res.status === 429 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 1200))
        continue
      }
      console.error('[email] resend status', res.status)
      return { ok: false, reason: res.status === 429 || res.status >= 500 ? 'retry' : 'rejected' }
    } catch (err) {
      console.error('[email] resend failed', err)
      return { ok: false, reason: 'retry' }
    }
  }
  return { ok: false, reason: 'retry' }
}
