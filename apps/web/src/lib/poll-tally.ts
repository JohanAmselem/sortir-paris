/** Qui veut quoi : la sortie en tête, et la suivante gardée en réserve. Pur, partagé avec l'écran. */
import type { InviteAnswer, PollReply } from './api-v2/contract'

export interface OptionTally {
  id: string
  yes: string[]
  maybe: string[]
  no: string[]
}

/** Dans l'ordre des envies : le plus de « oui », puis de « possible », puis le moins de « non ». */
export function tallyPoll(ids: string[], replies: PollReply[]): OptionTally[] {
  const of = (id: string, a: InviteAnswer) => replies.filter((r) => r.answers[id] === a).map((r) => r.name)
  return ids
    .map((id, i) => ({ i, id, yes: of(id, 'yes'), maybe: of(id, 'maybe'), no: of(id, 'no') }))
    .sort((a, b) => b.yes.length - a.yes.length || b.maybe.length - a.maybe.length || a.no.length - b.no.length || a.i - b.i)
    .map(({ i: _i, ...t }) => t)
}

/** « En tête » dès un oui ; « en réserve » dès que quelqu'un la dit possible. */
export function leaders(tally: OptionTally[]): { first: string | null; second: string | null } {
  const [a, b] = tally
  const first = a && a.yes.length ? a.id : null
  return { first, second: first && b && b.yes.length + b.maybe.length ? b.id : null }
}
