/**
 * « Carte » garde ce qu'on regarde : le jour et les filtres de la liste d'où l'on
 * vient (Ce soir, Ce week-end, Gratuit, Agenda, catégorie). Sans contexte, la carte
 * s'ouvre sur « Ce soir ». Et depuis la carte, « Agenda » rend la même liste. Pur.
 */

/** Filtres que la carte sait appliquer. */
const KEPT = ['when', 'cat', 'free', 'xcat', 'arr', 'max', 'zone', 'mood', 'topic', 'genre', 'hour', 'pres', 'q', 'raw'] as const

/** Ce que la page elle-même impose. */
function fromPath(pathname: string): Record<string, string> | null {
  if (pathname === '/ce-soir') return { when: 'tonight' }
  if (pathname === '/ce-week-end') return { when: 'weekend' }
  if (pathname === '/gratuit') return { free: '1' }
  if (pathname === '/agenda') return {}
  const month = /^\/agenda\/(\d{4}-\d{2})(?:\/([a-z-]+))?$/.exec(pathname)
  if (month) return { when: month[1], ...(month[2] ? { cat: month[2] } : {}) }
  const cat = /^\/categories\/([a-z-]+)$/.exec(pathname)
  if (cat) return { cat: cat[1] }
  return null
}

const href = (path: string, p: URLSearchParams) => {
  const s = p.toString()
  return s ? `${path}?${s}` : path
}

/** L'adresse de la carte depuis cette page. */
export function mapHref(pathname: string, search: URLSearchParams): string {
  const imposed = fromPath(pathname)
  if (!imposed) return '/carte'
  const p = new URLSearchParams()
  for (const k of KEPT) {
    const v = imposed[k] ?? search.get(k)
    if (v) p.set(k, v)
  }
  return href('/carte', p)
}

/** L'adresse de la liste depuis la carte : mêmes filtres, sans le cadrage. */
export function listHref(search: URLSearchParams): string {
  const p = new URLSearchParams()
  for (const k of KEPT) {
    const v = search.get(k)
    if (v) p.set(k, v)
  }
  const when = p.get('when')
  if (when === 'tonight' || when === 'weekend') {
    p.delete('when')
    return href(when === 'tonight' ? '/ce-soir' : '/ce-week-end', p)
  }
  return href('/agenda', p)
}
