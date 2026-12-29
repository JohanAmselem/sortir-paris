import { FIELD_LABEL } from '@/lib/controle/correction'
import type { ControlData, DoubtfulCard, PairView } from '@/lib/controle/data'
import { DAILY_MAX } from '@/lib/controle/motifs'
import { checkEvening, decidePair, decideTitle, giveBack, hideCard, markRight, separate } from './actions'
import { CorrectForm } from './correct-form'
import { formatHour } from '@/lib/agenda-view'
import { cardPrice } from '@/lib/format'
import { TRIAL_EVENINGS, VERIFIED_MAX, seenAt } from '@/lib/verified-tonight'
import type { EveningControl } from '@/lib/verified-tonight-server'

const shortDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' })
const btn = 't-small inline-flex min-h-[44px] items-center justify-center rounded-full px-4 font-semibold transition-colors'
const primary = `${btn} bg-ink text-paper hover:bg-primary-hover`
const ghost = `${btn} border border-border-strong text-ink hover:bg-surface-hover`
const chip = 't-small rounded-full bg-neon-soft px-2.5 py-0.5 font-semibold text-error'
const card = 'rounded-2xl border border-border bg-surface p-4 sm:p-5'

const s = (n: number) => (n > 1 ? 's' : '')

export function ControlView({ data, msg, err }: { data: ControlData; msg: string | null; err: string | null }) {
  const { doubts, evening, pairs, titles, corrections, places, cats } = data
  const tabs = [
    ['#a-verifier', 'À vérifier', doubts.cards.length],
    ['#ce-soir', 'Ce soir', evening.checked.length],
    ['#doublons', 'Doublons', pairs.left.event + pairs.left.venue],
    ['#titres', 'Titres', titles.left],
    ['#corrections', 'Corrections', corrections.length],
  ] as const

  return (
    <div className="mx-auto max-w-4xl px-4 pb-20 pt-8">
      <h1 className="t-display text-ink">Contrôle du catalogue</h1>
      <p className="t-small mt-1 text-text-secondary">Les fiches douteuses que tout le monde voit en ce moment, les plus en vue d’abord. {DAILY_MAX} au plus.</p>
      <nav aria-label="Parties de la page" className="mt-5 flex flex-wrap gap-2">
        {tabs.map(([href, label, n]) => (
          <a key={href} href={href} className={ghost}>
            {label} <span className="ml-1.5 text-text-secondary">{n}</span>
          </a>
        ))}
      </nav>
      {msg && <p className="t-small mt-6 rounded-xl bg-accent-soft px-4 py-3 text-ink" role="status">{msg}</p>}
      {err && <p className="t-small mt-6 rounded-xl bg-neon-soft px-4 py-3 text-error" role="alert">{err}</p>}

      <section id="a-verifier" aria-labelledby="h-verifier" className="mt-10 scroll-mt-24">
        <h2 id="h-verifier" className="t-title1 text-ink">À vérifier</h2>
        <p className="t-small mt-1 text-text-secondary">
          {doubts.cards.length === 0
            ? 'Rien à vérifier : aucune fiche en vue n’a de doute.'
            : doubts.waiting > 0
              ? `${doubts.waiting} autre${s(doubts.waiting)} fiche${s(doubts.waiting)} moins en vue attend${doubts.waiting > 1 ? 'ent' : ''} derrière celles-ci.`
              : 'Aucune autre fiche n’attend derrière celles-ci.'}
        </p>
        <ol className="mt-4 space-y-4">
          {doubts.cards.map((c) => (
            <Doubt key={c.id} c={c} categories={cats} />
          ))}
        </ol>
      </section>

      <Evening e={evening} />

      <section id="doublons" aria-labelledby="h-doublons" className="mt-14 scroll-mt-24">
        <h2 id="h-doublons" className="t-title1 text-ink">Doublons possibles</h2>
        <p className="t-small mt-1 text-text-secondary">
          {pairs.left.event} paire{s(pairs.left.event)} de fiches et {pairs.left.venue} de lieux, les plus proches d’abord. Rien n’est réuni sans toi, et tout se sépare.
        </p>
        <ul className="mt-4 space-y-4">
          {pairs.todo.map((p) => (
            <Pair key={`${p.a.id}${p.b.id}`} p={p} />
          ))}
        </ul>
        {pairs.done.length > 0 && (
          <>
            <h3 className="t-title3 mt-8 font-semibold text-ink">Réunies à la main</h3>
            <ul className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
              {pairs.done.map((p) => {
                const [kept, other] = p.kept === p.a.id ? [p.a, p.b] : [p.b, p.a]
                return (
                  <li key={`${p.a.id}${p.b.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <p className="t-small min-w-0 flex-1 basis-60 text-ink">
                      « {other.title} » mène à <a href={kept.url} className="font-semibold text-accent underline">{kept.title}</a>
                    </p>
                    <form action={separate}>
                      <PairIds p={p} />
                      <button className={ghost}>Séparer</button>
                    </form>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>

      <section id="titres" aria-labelledby="h-titres" className="mt-14 scroll-mt-24">
        <h2 id="h-titres" className="t-title1 text-ink">Titres trop longs</h2>
        <p className="t-small mt-1 text-text-secondary">
          {titles.left} titre{s(titles.left)} de plus de 90 caractères, dont {titles.blank} à écrire à la main. Le titre court sert dans les listes et le partage ; la fiche garde le titre d’origine.
        </p>
        <ul className="mt-4 space-y-4">
          {titles.rows.map((t) => (
            <li key={t.title} className={card}>
              <p className="t-small text-text-secondary">{t.title}</p>
              <form action={decideTitle} className="mt-3 flex flex-wrap items-end gap-2">
                <input type="hidden" name="title" value={t.title} />
                <label className="min-w-0 flex-1 basis-64">
                  <span className="sr-only">Titre court</span>
                  <input name="short" defaultValue={t.short ?? ''} maxLength={90} autoComplete="off" placeholder="Titre court à écrire" className="t-body min-h-[44px] w-full rounded-xl border border-border-strong bg-surface px-3 font-semibold text-ink" />
                </label>
                <button name="decision" value="ok" className={primary}>Publier ce titre court</button>
                <button name="decision" value="keep" className={ghost}>Garder l’original</button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section id="corrections" aria-labelledby="h-corrections" className="mt-14 scroll-mt-24">
        <h2 id="h-corrections" className="t-title1 text-ink">Corrections gardées</h2>
        <p className="t-small mt-1 text-text-secondary">
          {corrections.length === 0 ? 'Aucune correction pour l’instant.' : 'L’import ne les écrase pas. « Rendre à la source » remet ce qu’elle dit.'} Un changement se voit tout de suite sur la fiche, l’accueil et Ce soir, et partout en 30 minutes au plus.
        </p>
        <ul className="mt-4 space-y-3">
          {corrections.map((c) => (
            <li key={c.id} className={`${card} flex flex-wrap items-start justify-between gap-3`}>
              <div className="min-w-0 flex-1 basis-72">
                <a href={c.url} className="t-body font-semibold text-ink underline-offset-2 hover:underline">{c.title}</a>
                <p className="t-small mt-1 text-ink">
                  {FIELD_LABEL[c.field]} : {c.kept}. La source disait {c.source}.
                </p>
                {c.sourceNow && <p className="t-small mt-1 font-semibold text-error">Elle dit maintenant {c.sourceNow}.</p>}
                <p className="t-small mt-1 text-text-secondary">Le {shortDate.format(c.createdAt)} · {c.reason}</p>
              </div>
              <form action={giveBack}>
                <input type="hidden" name="id" value={c.id} />
                <button className={ghost}>Rendre à la source</button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <datalist id="lieux">
        {places.map((p) => (
          <option key={p.label} value={p.label} />
        ))}
      </datalist>
    </div>
  )
}

/** L'essai de quatorze soirs : trois sorties relues à la main entre 18 h et 18 h 30 (IDE-003). */
function Evening({ e }: { e: EveningControl }) {
  const line = (x: EveningControl['candidates'][number]['event']) => [formatHour(new Date(x.startDate)), x.venue?.name, cardPrice(x).label].filter(Boolean).join(' · ')
  const wrong = e.past.reduce((n, x) => n + x.wrong, 0)
  return (
    <section id="ce-soir" aria-labelledby="h-ce-soir" className="mt-14 scroll-mt-24">
      <h2 id="h-ce-soir" className="t-title1 text-ink">Trois sorties vérifiées ce soir</h2>
      <p className="t-small mt-1 text-text-secondary">
        Relis l’heure, le prix et les places sur le site du lieu, entre 18 h et 18 h 30. {e.on ? 'Ce que tu relis s’affiche sur l’accueil.' : 'Le bloc de l’accueil est éteint : rien ne s’affiche encore.'}
      </p>
      {e.past.length > 0 && (
        <p className="t-small mt-1 text-text-secondary">
          Essai : {e.past.length} soir{s(e.past.length)} sur {TRIAL_EVENINGS}, {Math.max(...e.past.map((x) => x.minutes))} min au plus de la première à la dernière relecture, {wrong} fausse{s(wrong)}.
        </p>
      )}
      {e.stop && <p className="t-small mt-3 rounded-xl bg-neon-soft px-4 py-3 text-error" role="alert">{e.stop}</p>}
      {e.checked.length > 0 && (
        <ul className="mt-4 space-y-3">
          {e.checked.map((c) => (
            <li key={c.event.id} className={card}>
              <p className="t-body font-semibold text-ink">{c.event.title}</p>
              <p className="t-small mt-1 text-text-secondary">{line(c.event)}</p>
              <p className={`t-small mt-1 font-semibold ${c.valid ? 'text-free' : 'text-text-secondary'}`}>
                {c.stillRight === false ? 'Fausse à 19 h : retirée de l’accueil.' : c.valid ? `${seenAt(c.checkedAt)}${c.stillRight ? ', encore juste à 19 h' : ''}` : 'Commencée, ou changée depuis ta relecture : elle ne s’affiche plus.'}
              </p>
              <form action={checkEvening} className="mt-3 flex flex-wrap gap-2">
                <input type="hidden" name="event" value={c.event.id} />
                {e.rating && (
                  <>
                    <button name="decision" value="right" className={ghost}>Encore juste à 19 h</button>
                    <button name="decision" value="wrong" className={ghost}>Fausse à 19 h</button>
                  </>
                )}
                <button name="decision" value="remove" className={ghost}>Retirer</button>
              </form>
            </li>
          ))}
        </ul>
      )}
      {e.checked.length < VERIFIED_MAX && (
        <ul className="mt-4 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
          {e.candidates.map(({ event, url }) => (
            <li key={event.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <p className="t-body font-semibold text-ink">{event.title}</p>
                <p className="t-small text-text-secondary">{line(event)}</p>
                <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="t-small inline-flex min-h-[44px] items-center font-semibold text-accent underline">Ouvrir la billetterie</a>
              </div>
              <form action={checkEvening}>
                <input type="hidden" name="event" value={event.id} />
                <button name="decision" value="checked" disabled={!e.open} className={`${primary} disabled:opacity-50`}>Heure, prix et places justes</button>
              </form>
            </li>
          ))}
          {e.candidates.length === 0 && <li className="t-small px-4 py-3 text-text-secondary">Aucune sortie de ce soir n’a à la fois une heure, un prix et un lien.</li>}
        </ul>
      )}
    </section>
  )
}

function Doubt({ c, categories }: { c: DoubtfulCard; categories: Array<{ slug: string; name: string }> }) {
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        {c.motifs.map((m) => (
          <span key={m.key + m.seen} className={chip}>{m.label}</span>
        ))}
        <span className="t-small text-text-secondary">{c.exposure}</span>
      </div>
      <h3 className="t-title3 mt-2 font-semibold text-ink">
        <a href={`/evenements/${c.slug}`} className="underline-offset-2 hover:underline">{c.title}</a>
      </h3>
      <p className="t-small mt-1 text-text-secondary">{[c.when, c.venue, c.price].filter(Boolean).join(' · ')}</p>
      {c.motifs.some((m) => m.detail) && <p className="t-small mt-2 text-ink">{c.motifs.map((m) => m.detail).filter(Boolean).join(' ')}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <form action={markRight}>
          <input type="hidden" name="event" value={c.id} />
          {c.motifs.map((m) => (
            <input key={m.key + m.seen} type="hidden" name="motif" value={`${m.key}|${m.seen}`} />
          ))}
          <button className={primary}>C’est juste</button>
        </form>
        <form action={hideCard}>
          <input type="hidden" name="event" value={c.id} />
          <input type="hidden" name="reason" value={`Masquée jusqu’à vérification : ${c.motifs[0].label}`} />
          <button className={ghost}>Masquer jusqu’à vérification</button>
        </form>
        {c.sourceUrl && (
          <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="t-small inline-flex min-h-[44px] items-center px-2 font-semibold text-accent underline">
            Voir sur {c.source}
          </a>
        )}
      </div>
      <CorrectForm card={c} categories={categories} />
    </li>
  )
}

function PairIds({ p }: { p: PairView }) {
  return (
    <>
      <input type="hidden" name="kind" value={p.kind} />
      <input type="hidden" name="a" value={p.a.id} />
      <input type="hidden" name="b" value={p.b.id} />
    </>
  )
}

function Pair({ p }: { p: PairView }) {
  return (
    <li className={card}>
      <form action={decidePair}>
        <PairIds p={p} />
        <fieldset>
          <legend className="t-small text-text-secondary">{p.kind === 'event' ? 'Fiche à garder si c’est la même sortie' : 'Lieu à garder si c’est le même endroit'}</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {[p.a, p.b].map((x) => (
              <div key={x.id} className="flex gap-3 rounded-xl border border-border bg-paper p-3">
                <input type="radio" name="kept" value={x.id} defaultChecked={x.id === p.kept} id={`k-${p.a.id}-${x.id}`} className="mt-1 size-5 shrink-0" />
                <div className="min-w-0">
                  <label htmlFor={`k-${p.a.id}-${x.id}`} className="t-body block break-words font-semibold text-ink">{x.title}</label>
                  <p className="t-small mt-1 text-text-secondary">{x.line}</p>
                  <a href={x.url} target="_blank" rel="noopener" className="t-small mt-1 inline-block text-accent underline">{x.source ? `Voir la fiche (${x.source})` : 'Voir le lieu'}</a>
                </div>
              </div>
            ))}
          </div>
        </fieldset>
        <div className="mt-3 flex flex-wrap gap-2">
          <button name="decision" value="same" className={primary}>{p.kind === 'event' ? 'Même sortie' : 'Même lieu'}</button>
          <button name="decision" value="two" className={ghost}>{p.kind === 'event' ? 'Deux séances' : 'Deux lieux'}</button>
          <button name="decision" value="later" className={ghost}>À laisser</button>
        </div>
      </form>
    </li>
  )
}
