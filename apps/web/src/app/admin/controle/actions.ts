'use server'

import { revalidatePath } from 'next/cache'
import { notFound, redirect } from 'next/navigation'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { categories, db, events, venues } from '@sortir/db'
import { isAdminEmail } from '@/lib/instagram/admin'
import { getSessionUser } from '@/lib/member/api'
import { FIELD_LABEL, dateCorrection, priceCorrection, stateCorrection, titleCorrection, type CorrectionField, type Parsed } from '@/lib/controle/correction'
import { locate } from '@/lib/controle/geocode'
import { rateEveningCheck, removeEveningCheck, saveEveningCheck } from '@/lib/verified-tonight-server'
import { keepApart, liftCorrection, mergePair, reviewTitle, saveChecks, saveCorrection, splitPair, type Target } from '@/lib/controle/store'

const PAGE = '/admin/controle'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Every action checks the admin again (server actions are public endpoints). */
async function requireAdmin() {
  const user = await getSessionUser()
  if (!user || !user.email_confirmed_at || !isAdminEmail(user.email)) notFound()
}

function done(msg: string, tone: 'ok' | 'error' = 'ok', anchor = ''): never {
  revalidatePath(PAGE)
  redirect(`${PAGE}?${tone === 'ok' ? 'msg' : 'err'}=${encodeURIComponent(msg)}${anchor}`)
}

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim()
function id(f: FormData, k: string): string {
  const v = str(f, k)
  if (!UUID.test(v)) done('Fiche introuvable.', 'error')
  return v
}

/** L'accueil, Ce soir et la fiche suivent tout de suite ; les autres pages en 30 minutes au plus. */
async function refresh(eventIds: string[]) {
  revalidatePath('/')
  revalidatePath('/ce-soir')
  for (const e of eventIds) {
    const [row] = await db.select({ slug: events.slug }).from(events).where(eq(events.id, e)).limit(1)
    if (row) revalidatePath(`/evenements/${row.slug}`)
  }
}

export async function markRight(f: FormData) {
  await requireAdmin()
  const event = id(f, 'event')
  const motifs = f.getAll('motif').flatMap((m) => {
    const [key, ...seen] = String(m).split('|')
    return key ? [{ key, seen: seen.join('|') }] : []
  })
  await saveChecks(event, motifs)
  done('Noté : c’est juste. La fiche ne reviendra que si quelque chose change.')
}

export async function hideCard(f: FormData) {
  await requireAdmin()
  const event = id(f, 'event')
  const c = stateCorrection('hidden')
  if ('error' in c) done(c.error, 'error')
  await saveCorrection({ event }, 'state', c, str(f, 'reason') || 'Masquée jusqu’à vérification')
  await refresh([event])
  done('Fiche masquée. Elle reste masquée, même après l’import, jusqu’à ce que tu la rendes à la source.', 'ok', '#corrections')
}

export async function correctCard(f: FormData) {
  await requireAdmin()
  const event = id(f, 'event')
  const field = str(f, 'field') as CorrectionField
  const reason = str(f, 'reason').slice(0, 300)
  if (!(field in FIELD_LABEL)) done('Choisis ce que tu corriges.', 'error')
  if (reason.length < 3) done('Écris la raison en quelques mots : elle est gardée avec la correction.', 'error')
  const [row] = await db.select({ endDate: events.endDate, venueId: events.venueId }).from(events).where(eq(events.id, event)).limit(1)
  if (!row) done('Fiche introuvable.', 'error')

  let target: Target = { event }
  let c: Parsed
  let note = ''
  if (field === 'title') c = titleCorrection(str(f, 'title'))
  else if (field === 'date') c = dateCorrection(str(f, 'date'), str(f, 'time'), str(f, 'end'), { end: row.endDate != null })
  else if (field === 'price') c = priceCorrection(str(f, 'price'), f.get('from') === 'on')
  else if (field === 'state') c = stateCorrection(str(f, 'state'))
  else if (field === 'category') {
    const [cat] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, str(f, 'category'))).limit(1)
    c = cat ? { value: { category_id: cat.id }, watched: ['category_id'] } : { error: 'Choisis une catégorie.' }
  } else if (field === 'venue') {
    const [name, ...rest] = str(f, 'venue').split(' · ')
    const found = await db
      .select({ id: venues.id })
      .from(venues)
      .where(and(sql`lower(${venues.name}) = ${name.toLowerCase()}`, isNull(venues.canonicalVenueId), rest.length ? eq(venues.address, rest.join(' · ')) : undefined))
      .limit(2)
    c = found.length === 1 ? { value: { venue_id: found[0].id }, watched: ['venue_id'] } : { error: found.length ? 'Plusieurs lieux portent ce nom : choisis-le dans la liste, avec son adresse.' : 'Lieu introuvable : choisis-le dans la liste.' }
  } else {
    const address = str(f, 'address')
    const zip = str(f, 'zip')
    if (!row.venueId) done('Cette fiche n’a pas de lieu.', 'error')
    if (address.length < 4 || !/^\d{5}$/.test(zip)) c = { error: 'Écris l’adresse et un code postal à cinq chiffres.' }
    else {
      const at = await locate(address, zip)
      target = { venue: row.venueId }
      c = { value: { address, zip_code: zip, ...(at ?? {}) }, watched: ['address', 'zip_code'] }
      if (!at) note = ' La position sur la carte n’a pas bougé : adresse non reconnue par le service public.'
    }
  }
  if ('error' in c) done(c.error, 'error')
  if (!(await saveCorrection(target, field, c, reason))) done('Fiche introuvable.', 'error')
  await refresh([event])
  done(`${FIELD_LABEL[field]} : correction gardée. L’import ne l’écrasera pas.${note}`)
}

export async function giveBack(f: FormData) {
  await requireAdmin()
  const ok = await liftCorrection(id(f, 'id'))
  revalidatePath('/')
  done(ok ? 'Rendu à la source : la fiche reprend ce qu’elle dit.' : 'Cette correction est déjà levée.', ok ? 'ok' : 'error', '#corrections')
}

/** « Trois sorties vérifiées ce soir » : relue, retirée, ou jugée à 19 h. */
export async function checkEvening(f: FormData) {
  await requireAdmin()
  const event = id(f, 'event')
  const decision = str(f, 'decision')
  if (decision === 'checked') {
    const r = await saveEveningCheck(event)
    revalidatePath('/')
    if (r === 'closed') done('Une relecture se fait entre 18 h et 18 h 30.', 'error', '#ce-soir')
    if (r === 'full') done('Déjà trois sorties relues ce soir. Retires-en une d’abord.', 'error', '#ce-soir')
    if (r === 'gone') done('Cette sortie n’a plus l’heure, le prix ou les places qu’il faut.', 'error', '#ce-soir')
    done('Relue. L’heure de ta relecture est gardée avec la sortie.', 'ok', '#ce-soir')
  }
  if (decision === 'remove') await removeEveningCheck(event)
  else await rateEveningCheck(event, decision === 'right')
  revalidatePath('/')
  done(decision === 'remove' ? 'Retirée des sorties vérifiées.' : decision === 'right' ? 'Noté : encore juste à 19 h.' : 'Noté : elle était fausse. Elle quitte l’accueil.', 'ok', '#ce-soir')
}

function pair(f: FormData) {
  const kind = str(f, 'kind') === 'venue' ? ('venue' as const) : ('event' as const)
  return [kind, id(f, 'a'), id(f, 'b')] as const
}

export async function decidePair(f: FormData) {
  await requireAdmin()
  const [kind, a, b] = pair(f)
  const decision = str(f, 'decision')
  if (decision === 'same') {
    const ok = await mergePair(kind, a, b, id(f, 'kept'))
    if (ok && kind === 'event') await refresh([a, b])
    done(ok ? 'Réunies. L’ancien lien mène à la fiche gardée.' : 'Cette paire a déjà bougé : recharge la liste.', ok ? 'ok' : 'error', '#doublons')
  }
  const ok = await keepApart(kind, a, b, decision === 'two' ? 'two' : 'later')
  done(ok ? (decision === 'two' ? 'Noté : ce sont deux sorties. Elles ne seront jamais réunies.' : 'Laissée de côté.') : 'Cette paire a déjà bougé : recharge la liste.', ok ? 'ok' : 'error', '#doublons')
}

export async function separate(f: FormData) {
  await requireAdmin()
  const [kind, a, b] = pair(f)
  const ok = await splitPair(kind, a, b)
  if (ok && kind === 'event') await refresh([a, b])
  done(ok ? 'Séparées : chacune a retrouvé sa page.' : 'Cette paire n’est plus réunie.', ok ? 'ok' : 'error', '#doublons')
}

export async function decideTitle(f: FormData) {
  await requireAdmin()
  const title = String(f.get('title') ?? '')
  const keep = str(f, 'decision') === 'keep'
  const short = str(f, 'short').replace(/\s+/g, ' ')
  if (!keep && (short.length < 2 || short.length > 90)) done('Un titre court fait 2 à 90 caractères.', 'error', '#titres')
  const ok = await reviewTitle(title, keep ? null : short)
  if (ok) revalidatePath('/')
  done(ok ? (keep ? 'Titre d’origine gardé partout.' : 'Titre court publié dans les listes et le partage. La fiche garde le titre d’origine.') : 'Ce titre n’est plus dans la liste.', ok ? 'ok' : 'error', '#titres')
}
