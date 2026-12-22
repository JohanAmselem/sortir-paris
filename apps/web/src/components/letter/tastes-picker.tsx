'use client'

import { Check, ChevronDown } from 'lucide-react'
import { ARRONDISSEMENTS, CATEGORIES } from '@/lib/events/taxonomy'
import { BUDGETS, GENRES, MUSIC_CATEGORIES, type Tastes } from '@/lib/tastes'
import { cn } from '@/lib/utils'

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

function Tile({ on, onClick, children, className }: { on: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        't-body flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left font-semibold transition-colors',
        on ? 'border-accent bg-accent-soft text-accent' : 'border-border-strong bg-surface text-ink hover:border-ink',
        className
      )}
    >
      {children}
      <Check className={cn('h-4 w-4 shrink-0', !on && 'invisible')} aria-hidden />
    </button>
  )
}

/**
 * Les goûts, en tuiles : ce qui plaît, le style de musique (seulement si la
 * musique est choisie), puis quartiers et budget, repliés et facultatifs.
 */
export function TastesPicker({ value, onChange }: { value: Tastes; onChange: (t: Tastes) => void }) {
  const set = (patch: Partial<Tastes>) => onChange({ ...value, ...patch })
  const music = value.genres.length > 0 || value.categories.some((c) => MUSIC_CATEGORIES.includes(c))
  const details = [value.zones.join(', '), value.budget === 'any' ? '' : BUDGETS.find((b) => b.value === value.budget)?.label].filter(Boolean).join(' · ')

  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="t-title3 text-ink">Ce que tu aimes</legend>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {CATEGORIES.map((c) => (
            <Tile
              key={c.slug}
              on={value.categories.includes(c.slug)}
              onClick={() => {
                const categories = toggle(value.categories, c.slug)
                // Plus aucune musique choisie : les styles n'ont plus de sens.
                set({ categories, genres: categories.some((x) => MUSIC_CATEGORIES.includes(x)) ? value.genres : [] })
              }}
            >
              {c.plural}
            </Tile>
          ))}
          <Tile on={value.family} onClick={() => set({ family: !value.family })}>
            En famille
          </Tile>
        </div>
      </fieldset>

      {music && (
        <fieldset>
          <legend className="t-title3 text-ink">Quelle musique ?</legend>
          <p className="t-small mt-1 text-text-muted">Rien de coché : tous les styles.</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {GENRES.map((g) => (
              <Tile key={g.slug} on={value.genres.includes(g.slug)} onClick={() => set({ genres: toggle(value.genres, g.slug) })}>
                {g.label}
              </Tile>
            ))}
          </div>
        </fieldset>
      )}

      <details className="group rounded-xl border border-border">
        <summary className="t-body flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 truncate">
            Quartiers et budget <span className="font-normal text-text-muted">· {details || 'facultatif'}</span>
          </span>
          <ChevronDown className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-5 border-t border-border p-4">
          <fieldset>
            <legend className="t-small font-semibold text-text-secondary">Là où tu sors (rien de coché : tout Paris)</legend>
            <div className="mt-2 grid grid-cols-5 gap-1.5 sm:grid-cols-10">
              {ARRONDISSEMENTS.map((a) => {
                const on = value.zones.includes(a)
                return (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${a} arrondissement`}
                    onClick={() => set({ zones: toggle(value.zones, a) })}
                    className={cn(
                      't-small flex h-11 items-center justify-center rounded-lg border font-semibold transition-colors',
                      on ? 'border-accent bg-accent-soft text-accent' : 'border-border-strong text-ink hover:border-ink'
                    )}
                  >
                    {a}
                  </button>
                )
              })}
            </div>
          </fieldset>
          <fieldset>
            <legend className="t-small font-semibold text-text-secondary">Ton budget</legend>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {BUDGETS.map((b) => (
                <Tile key={b.value} on={value.budget === b.value} onClick={() => set({ budget: b.value })}>
                  {b.label}
                </Tile>
              ))}
            </div>
          </fieldset>
        </div>
      </details>
    </div>
  )
}
