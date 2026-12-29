import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, newsletterSubscribers } from '@sortir/db'
import { sendMessage } from '@/lib/email'
import { letterFrom, manageUrl } from '@/lib/letter/run'
import { MAX_LETTER_FOLLOWS } from '@/lib/letter/followed'
import { cleanArtists, resolveVenues } from '@/lib/letter/lists'
import { cleanFrequency, frequencyMeta, type Frequency } from '@/lib/letter/frequency'
import { findByEmail, frequencyChange, newToken, type Subscriber } from '@/lib/letter/store'
import { errors, limit, parseBody } from '@/lib/member/api'
import { absoluteUrl } from '@/lib/site'
import { tastesSchema } from '@/lib/tastes-schema'

export const dynamic = 'force-dynamic'

const bodySchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, 'Adresse e-mail invalide.')
    .pipe(z.email({ message: 'Adresse e-mail invalide.' })),
  tastes: tastesSchema.optional(),
  /** Absent du petit formulaire des fiches : chaque semaine, ou le rythme choisi avant. */
  frequency: z.enum(['weekly', 'biweekly', 'monthly']).optional(),
  venueIds: z.array(z.uuid()).max(MAX_LETTER_FOLLOWS).optional(),
  artists: z.array(z.string().max(160)).max(MAX_LETTER_FOLLOWS).optional(),
  /** Honeypot: hidden field, humans leave it empty. */
  website: z.string().max(500).optional(),
  source: z
    .string()
    .max(40)
    .regex(/^[a-z0-9_-]*$/i)
    .optional(),
})

const emailEnabled = () => Boolean(process.env.RESEND_API_KEY)

/** Same answer whatever the address's state: never reveals whether someone is subscribed. */
const neutral = () => NextResponse.json({ ok: true, confirmBy: emailEnabled() ? 'email' : 'later' })

const button = (href: string, label: string) =>
  `<p style="margin:24px 0"><a href="${href}" style="display:inline-block;background:#17141f;color:#ffffff;font-weight:700;text-decoration:none;padding:14px 24px;border-radius:999px">${label}</a></p>`
const wrap = (inner: string) =>
  `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;color:#17141f;max-width:520px;margin:0 auto;padding:16px">${inner}</div>`

async function sendConfirmation(email: string, token: string, frequency: Frequency): Promise<void> {
  const { every } = frequencyMeta(frequency)
  const link = absoluteUrl(`/api/newsletter/confirm?token=${encodeURIComponent(token)}`)
  await sendMessage({
    from: letterFrom(),
    to: email,
    subject: 'Confirme ton inscription à La lettre Paname',
    text: `Salut !\n\nPlus qu'un clic pour recevoir ${every} tes sorties à Paris, choisies selon tes goûts :\n${link}\n\nSi tu n'as rien demandé, ignore ce message : tu ne recevras rien.`,
    html: wrap(
      `<p>Salut !</p><p>Plus qu’un clic pour recevoir ${every} tes sorties à Paris, choisies selon tes goûts.</p>${button(link, 'Je confirme')}<p style="font-size:14px;color:#5b5668">Si tu n’as rien demandé, ignore ce message : tu ne recevras rien.</p>`
    ),
  })
}

/** Déjà inscrit : ses goûts ne changent pas depuis un formulaire public, on lui envoie son lien. */
async function sendManageLink(sub: Subscriber): Promise<void> {
  const link = manageUrl(sub.manageToken)
  await sendMessage({
    from: letterFrom(),
    to: sub.email,
    subject: 'Tu reçois déjà La lettre Paname',
    text: `Salut !\n\nTu es déjà inscrit à la lettre. Pour changer tes goûts ou le rythme, faire une pause ou te désinscrire :\n${link}`,
    html: wrap(`<p>Salut !</p><p>Cette adresse reçoit déjà la lettre. Pour changer tes goûts ou le rythme, faire une pause ou te désinscrire :</p>${button(link, 'Régler ma lettre')}`),
  })
}

// POST /api/newsletter — double opt-in signup.
export async function POST(request: NextRequest) {
  const limited = limit(request, 'newsletter', 5, 10 * 60_000)
  if (limited) return limited
  const body = await parseBody(request, bodySchema)
  if (!body.ok) return body.response
  const { email, website, source, tastes, frequency, venueIds, artists } = body.data
  if (website) return neutral() // bot

  try {
    const existing = await findByEmail(email)
    // At most one e-mail per address and per hour, whoever asks.
    const mayWrite = !limit(request, 'newsletter-address', 1, 60 * 60_000, email)

    if (existing?.confirmed && !existing.unsubscribed) {
      if (mayWrite) await sendManageLink(existing)
      return neutral()
    }
    // Someone who marked us as spam, or a dead address: silence.
    if (existing?.stoppedReason === 'complaint' || existing?.stoppedReason === 'bounce') return neutral()

    const rhythm = frequency ?? cleanFrequency(existing?.frequency)
    const choices = {
      ...frequencyChange(rhythm),
      ...(tastes ?? {}),
      ...(venueIds ? { venueIds: (await resolveVenues(venueIds)).map((v) => v.id) } : {}),
      ...(artists ? { artists: cleanArtists(artists) } : {}),
    }
    if (existing) {
      if (!mayWrite) return neutral()
      // Pending, or left and coming back: nothing restarts before the click in the e-mail.
      const token = existing.confirmToken ?? newToken()
      await db.update(newsletterSubscribers).set({ ...choices, confirmToken: token }).where(eq(newsletterSubscribers.id, existing.id))
      await sendConfirmation(existing.email, token, rhythm)
      return neutral()
    }
    const token = newToken()
    const inserted = await db
      .insert(newsletterSubscribers)
      .values({ email, confirmToken: token, source: source || 'site', ...choices })
      .onConflictDoNothing()
      .returning({ id: newsletterSubscribers.id })
    if (inserted.length) await sendConfirmation(email, token, rhythm)
    return neutral()
  } catch (err) {
    console.error('[api/newsletter] failed', err)
    return errors.server()
  }
}
