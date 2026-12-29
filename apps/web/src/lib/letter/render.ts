/**
 * La lettre Paname : objet, version HTML et version texte. PUR, testé.
 * HTML en tableaux et styles en ligne (Gmail, Outlook), clair et sombre,
 * moins de 100 Ko (au-delà, Gmail coupe). Aucun pixel d'ouverture, aucun lien suivi.
 */
import { escapeHtml } from '../alerts'
import { cardPrice, safeUrl } from '../format'
import { hdImageUrl } from '../images'
import { isOptimizedImage } from '../image-hosts'
import { formatLongDay, formatShortDay, formatTime, isLongRun, parisNightDay } from '../paris-time'
import { hasTastes, tastesSummary, type Tastes } from '../tastes'
import { letterEvents, type LetterContent } from './compose'
import { frequencyMeta, type Frequency } from './frequency'
import type { CardEvent } from '../events/types'

export interface LetterLinks {
  absoluteUrl: (path: string) => string
  /** Page de gestion sans mot de passe (goûts, rythme, pause, désinscription). */
  manageUrl: string
  /** « Voir toutes mes sorties » : l'Agenda filtré. */
  allUrl: string
}

export interface RenderedLetter {
  subject: string
  html: string
  text: string
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const weekday = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long' })
const nb = (s: string) => s.replace(/(\d{1,2})h(\d{2})?\b/g, (_, h: string, m?: string) => (m ? `${h}\u00a0h\u00a0${m}` : `${h}\u00a0h`))

/** « Jeudi 24 décembre à 20 h 30 », « Jusqu’au 17 janv. 2027 ». */
export function whenLine(e: CardEvent, now: Date): string {
  const start = new Date(e.startDate)
  if (isLongRun(e) && e.endDate) {
    return start <= now ? `Jusqu’au ${formatShortDay(new Date(e.endDate), now)}` : `Dès le ${formatShortDay(start, now)}`
  }
  // Une sortie à 1 h du matin appartient à la soirée de la veille.
  const d = parisNightDay(start)
  const day = cap(formatLongDay(new Date(Date.UTC(d.year, d.month - 1, d.day, 11)), now))
  return e.timeKnown ? nb(`${day} à ${formatTime(start)}`) : day
}

function whereLine(e: CardEvent): string {
  if (e.film && e.film.salles > 1) return `${e.film.salles} salles`
  if (!e.venue) return ''
  const area = e.venue.arrondissement ?? e.venue.city ?? null
  return area ? `${e.venue.name}, ${area}` : e.venue.name
}

function priceLine(e: CardEvent): string {
  const p = cardPrice(e)
  return p.tone === 'unknown' ? '' : p.label
}

const pathOf = (e: CardEvent) => (e.film ? `/films/${e.film.slug}` : `/evenements/${e.slug}`)

const GENERIC_HEAD = /^(spectacles?|expos?(ition)?s?( photos?)?|concerts?|ateliers?|visites?( guidées?)?|conférences?|théâtre|soirée|festival|ciné-?concert|zoom sur\W*)$/i

/** Titre court pour l'objet : avant « : », « - » ou « ( », 34 signes au plus, coupé à un mot. */
export function shortTitle(title: string, max = 34): string {
  const parts = title.split(/\s*[:(|]\s*|\s+[-–—]\s+/).map((x) => x.trim()).filter((x) => x.length >= 3)
  // « Spectacle : Dans ma paume » : le premier mot ne dit rien, on prend la suite.
  const head = parts.length > 1 && GENERIC_HEAD.test(parts[0]) ? parts[1] : (parts[0] ?? title.trim())
  // Un titre de plusieurs mots tout en capitales crie dans une boîte de réception.
  const base = /\s/.test(head) && head === head.toUpperCase() && /[A-Z]{3}/.test(head) ? cap(head.toLowerCase()) : head
  if (base.length <= max) return base
  let cut = base.slice(0, max + 1).replace(/\s+\S*$/, '')
  // Jamais un guillemet resté ouvert, ni un petit mot en suspens (« … par »).
  if (cut.lastIndexOf('«') > cut.lastIndexOf('»')) cut = cut.slice(0, cut.lastIndexOf('«'))
  cut = cut.replace(/(\s+(?:par|de|du|des|d’|le|la|les|et|à|au|aux|en|un|une|avec|pour|sur))+\s*$/i, '').replace(/[\s,;:]+$/, '')
  return cut + '…'
}

/** Un titre qui tient en entier dans l'objet. */
const fits = (e: CardEvent) => !shortTitle(e.title).endsWith('…')

/** Dans l'objet, « 3 janv. » suffit : l'année ne sert qu'au-delà de six mois. */
const nearDay = (d: Date, now: Date) => (d.getTime() - now.getTime() < 180 * 86400_000 ? formatShortDay(d, now).replace(/ \d{4}$/, '') : formatShortDay(d, now))

function subjectBit(e: CardEvent, now: Date): string {
  if (isLongRun(e) && e.endDate) return `${shortTitle(e.title)} jusqu’au ${nearDay(new Date(e.endDate), now)}`
  const start = new Date(e.startDate)
  const days = (start.getTime() - now.getTime()) / 86400_000
  const d = parisNightDay(start)
  const noon = new Date(Date.UTC(d.year, d.month - 1, d.day, 11))
  return `${shortTitle(e.title)} ${days < 6.5 ? weekday.format(noon) : `le ${nearDay(noon, now)}`}`
}

/** « Jazz Meeting samedi, Cézanne jusqu’au 17 janv. 2027 et 6 autres idées ». */
export function letterSubject(c: LetterContent, now: Date): string {
  const all = letterEvents(c)
  const first = c.followed[0] ?? c.lead.find((e) => fits(e) && !isLongRun(e)) ?? c.lead.find(fits) ?? c.lead[0] ?? all[0]
  if (!first) return 'Tes sorties à Paris'
  const others = [...c.ending, ...c.period, ...c.next].filter((e) => e.id !== first.id && e.category?.slug !== first.category?.slug)
  const second = others.find(fits) ?? others[0] ?? all.find((e) => e.id !== first.id)
  const rest = all.length - (second ? 2 : 1)
  const bits = [subjectBit(first, now), second ? subjectBit(second, now) : null].filter(Boolean).join(', ')
  return rest > 0 ? `${bits} et ${rest} autre${rest > 1 ? 's' : ''} idée${rest > 1 ? 's' : ''}` : bits
}

/** Vignette par l'optimiseur du site (poids réduit) ; adresse directe pour les hôtes non gérés. */
function imageUrl(e: CardEvent, links: LetterLinks): string | null {
  const src = safeUrl(hdImageUrl(e.imageUrl))
  if (!src) return null
  return isOptimizedImage(src) ? links.absoluteUrl(`/_next/image?url=${encodeURIComponent(src)}&w=256&q=75`) : src
}

const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif"

function itemHtml(e: CardEvent, now: Date, links: LetterLinks, picture: boolean): string {
  const url = escapeHtml(links.absoluteUrl(pathOf(e)))
  const img = picture ? imageUrl(e, links) : null
  const meta = [whereLine(e), priceLine(e)].filter(Boolean).join(' · ')
  return [
    '<tr><td class="line" style="padding:14px 0;border-top:1px solid #e7e4ee"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>',
    img
      ? `<td width="88" valign="top" style="padding-right:14px"><a href="${url}"><img src="${escapeHtml(img)}" width="88" height="88" alt="" style="display:block;width:88px;height:88px;object-fit:cover;border-radius:10px;border:0;background:#e7e4ee"></a></td>`
      : '',
    `<td valign="top" style="${FONT}">`,
    `<div class="accent" style="font-size:13px;font-weight:700;color:#6a3fd6">${escapeHtml(whenLine(e, now))}</div>`,
    `<a href="${url}" class="ink" style="font-size:17px;line-height:1.3;font-weight:700;color:#17141f;text-decoration:none">${escapeHtml(e.title)}</a>`,
    meta ? `<div class="soft" style="font-size:14px;color:#5b5668;margin-top:2px">${escapeHtml(meta)}</div>` : '',
    e.reason ? `<div class="soft" style="font-size:13px;color:#5b5668;margin-top:4px">${escapeHtml(e.reason)}</div>` : '',
    '</td></tr></table></td></tr>',
  ].join('')
}

function itemText(e: CardEvent, now: Date, links: LetterLinks): string[] {
  const meta = [whereLine(e), priceLine(e), e.reason].filter(Boolean).join(' · ')
  return [`- ${e.title}`, `  ${whenLine(e, now)}${meta ? ` · ${meta}` : ''}`, `  ${links.absoluteUrl(pathOf(e))}`]
}

export function renderLetter(c: LetterContent, tastes: Tastes, links: LetterLinks, now: Date, frequency: Frequency = 'weekly'): RenderedLetter {
  const subject = letterSubject(c, now)
  const rhythm = frequencyMeta(frequency)
  const reach =
    tastes.zones.length && c.reach !== 'zone'
      ? c.reach === 'near'
        ? `Peu de choix dans tes quartiers ${rhythm.period} : on a regardé juste à côté.`
        : `Peu de choix dans tes quartiers ${rhythm.period} : on a cherché dans tout Paris.`
      : null
  const sections: Array<{ title: string; note?: string | null; list: CardEvent[]; picture: boolean }> = [
    { title: 'Tes lieux et tes artistes', note: 'Nouvelles dates à Paris.', list: c.followed, picture: true },
    { title: rhythm.section, note: reach, list: c.period, picture: true },
    { title: 'Bientôt fini', list: c.ending, picture: false },
    { title: 'Les semaines à venir', list: c.next, picture: false },
    { title: 'À réserver cette année', list: c.year, picture: false },
    { title: 'Pour changer', note: 'Hors de tes habitudes, au cas où.', list: c.discovery ? [c.discovery] : [], picture: true },
  ].filter((s) => s.list.length)

  const total = letterEvents(c).length
  const summary = hasTastes(tastes) ? `Selon tes goûts, ${rhythm.every} : ${tastesSummary(tastes)}` : 'Tu n’as pas encore choisi tes goûts : voici un peu de tout.'
  const preheader = `${total} idées de sorties à Paris, choisies pour toi.`
  const manage = (action: string) => `${links.manageUrl}${links.manageUrl.includes('?') ? '&' : '?'}action=${action}`
  const footer = [
    { label: 'Changer mes goûts', url: manage('gouts') },
    { label: 'Moins de ça', url: manage('moins') },
    { label: 'Changer le rythme', url: manage('rythme') },
    { label: 'Une pause d’un mois', url: manage('pause') },
    { label: 'Me désinscrire', url: manage('stop') },
  ]

  const html = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">',
    `<title>${escapeHtml(subject)}</title>`,
    '<style>@media (prefers-color-scheme:dark){.page{background:#0c0b11!important}.card{background:#17151f!important}.ink{color:#f5f2ec!important}.soft{color:#b9b3c6!important}.accent{color:#b79bff!important}.line{border-color:#2c2938!important}.btn{background:#f5f2ec!important;color:#0c0b11!important}}</style>',
    '</head><body class="page" style="margin:0;padding:0;background:#f4f2f8">',
    `<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preheader)}</div>`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="page" style="background:#f4f2f8"><tr><td align="center" style="padding:20px 10px">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="card" style="max-width:600px;background:#ffffff;border-radius:16px"><tr><td style="padding:26px 20px">',
    `<div class="ink" style="${FONT};font-size:13px;font-weight:800;letter-spacing:.16em;color:#17141f">LA LETTRE PANAME</div>`,
    `<h1 class="ink" style="${FONT};font-size:26px;line-height:1.2;margin:12px 0 6px;color:#17141f">${rhythm.title}</h1>`,
    `<p class="soft" style="${FONT};font-size:14px;line-height:1.5;color:#5b5668;margin:0">${escapeHtml(summary)}. <a href="${escapeHtml(manage('gouts'))}" class="accent" style="color:#6a3fd6">${hasTastes(tastes) ? 'Changer' : 'Choisir mes goûts'}</a></p>`,
    ...sections.map((s) =>
      [
        `<h2 class="ink" style="${FONT};font-size:20px;margin:28px 0 ${s.note ? '2px' : '10px'};color:#17141f">${escapeHtml(s.title)}</h2>`,
        s.note ? `<p class="soft" style="${FONT};font-size:14px;color:#5b5668;margin:0 0 10px">${escapeHtml(s.note)}</p>` : '',
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">',
        ...s.list.map((e) => itemHtml(e, now, links, s.picture)),
        '</table>',
      ].join('')
    ),
    `<div style="text-align:center;padding:26px 0 6px"><a href="${escapeHtml(links.allUrl)}" class="btn" style="${FONT};display:inline-block;background:#17141f;color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;padding:14px 26px;border-radius:999px">Voir toutes mes sorties</a></div>`,
    '</td></tr></table>',
    `<p class="soft" style="${FONT};max-width:560px;font-size:12px;line-height:1.7;color:#5b5668;margin:18px auto 0">Tu reçois cette lettre ${rhythm.every} parce que tu l’as demandée sur Paname Club. Vérifie l’horaire et le prix auprès de l’organisateur avant de partir.<br>`,
    footer.map((l) => `<a href="${escapeHtml(l.url)}" class="soft" style="color:#5b5668">${escapeHtml(l.label)}</a>`).join(' · '),
    '</p></td></tr></table></body></html>',
  ].join('')

  const text = [
    'LA LETTRE PANAME',
    summary + '.',
    '',
    ...sections.flatMap((s) => [s.title.toUpperCase(), ...(s.note ? [s.note] : []), ...s.list.flatMap((e) => itemText(e, now, links)), '']),
    `Voir toutes mes sorties : ${links.allUrl}`,
    '',
    `Tu reçois cette lettre ${rhythm.every} parce que tu l’as demandée sur Paname Club.`,
    ...footer.map((l) => `${l.label} : ${l.url}`),
  ].join('\n')

  return { subject, html, text }
}
