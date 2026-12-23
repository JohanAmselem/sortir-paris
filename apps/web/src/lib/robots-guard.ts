/**
 * robots.txt interdit déjà les pages filtrées (« /*? »). Chaque combinaison de filtres coûte
 * plusieurs lectures lourdes : les robots qui passent outre saturaient la base (23/12/2026).
 * Les aperçus de liens partagés (messageries, réseaux) restent servis.
 */
const ROBOT = /bot\b|bot\/|crawl|spider|slurp|externalagent|externalfetcher|bytespider|scrapy|python-requests|python-urllib|go-http-client/i
const LINK_PREVIEW = /facebookexternalhit|twitterbot|whatsapp|telegrambot|slackbot|linkedinbot|discordbot|pinterestbot|applebot/i
/** Paramètres de mesure : ils ne changent pas la page, un robot peut les suivre. */
const HARMLESS = /^(utm_\w+|fbclid|gclid|msclkid|ref|_rsc)$/i

export function isRefusedCrawl(userAgent: string | null, params: URLSearchParams): boolean {
  if (!userAgent || !ROBOT.test(userAgent) || LINK_PREVIEW.test(userAgent)) return false
  return [...params.keys()].some((k) => !HARMLESS.test(k))
}
