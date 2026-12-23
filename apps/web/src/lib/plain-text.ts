/**
 * Texte d'une source sans ses balises Markdown : « ### **Découvrez !** » → « Découvrez ! ».
 * Même règle qu'à la collecte (scrapers/utils/descriptions.py, strip_markdown) : ici elle
 * couvre les fiches déjà enregistrées. Pur, sans dépendance.
 */
export function plainText<T extends string | null | undefined>(text: T): T {
  if (!text || !/[*_#[\\]/.test(text)) return text
  const out = text
    .replace(/!?\[([^[\]]*)\]\((?:https?:|mailto:|tel:|\/)[^\s)]*(?:\s+"[^"]*")?\)/gi, '$1')
    .replace(/(^|\s)#{1,6}\s+(?=\S)/g, '$1')
    .replace(/(\*\*|__)(\S|\S[\s\S]*?\S)\1/g, '$2')
    .replace(/\*\*/g, '')
    .replace(/(^|[^\w*])\*([^\s*]|[^\s*][^*\n]{0,200}?[^\s*])\*(?![\w*])/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+.!~>|-])/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
  return out as T
}
