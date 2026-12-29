/** Signaler une erreur sur une fiche (IDE-005). Un signalement entre dans le contrôle du catalogue, il ne change jamais la fiche. */
export const REPORT_KINDS = ['soldout', 'date', 'venue', 'price'] as const
export type ReportKind = (typeof REPORT_KINDS)[number]

/** Les boutons, sous la fiche. */
export const REPORT_LABEL: Record<ReportKind, string> = {
  soldout: 'C’est complet',
  date: 'Mauvais jour ou heure',
  venue: 'Mauvais lieu',
  price: 'Mauvais prix',
}

/** « 3 visiteurs signalent : c’est complet. 1 visiteur signale : mauvais prix. » */
export function reportText(counts: Array<{ kind: ReportKind; n: number }>): string {
  return [...counts]
    .sort((a, b) => b.n - a.n || REPORT_KINDS.indexOf(a.kind) - REPORT_KINDS.indexOf(b.kind))
    .map(({ kind, n }) => `${n} visiteur${n > 1 ? 's signalent' : ' signale'} : ${REPORT_LABEL[kind].replace(/^./, (c) => c.toLowerCase())}.`)
    .join(' ')
}
