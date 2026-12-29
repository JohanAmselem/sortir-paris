'use client'

import { useId, useState } from 'react'
import { FIELD_LABEL, STATES, type CorrectionField } from '@/lib/controle/correction'
import type { DoubtfulCard } from '@/lib/controle/data'
import { correctCard } from './actions'

const input = 't-body min-h-[44px] w-full rounded-xl border border-border-strong bg-surface px-3 text-ink'
const FIRST: Record<string, CorrectionField> = { hour: 'date', price: 'price', soldout: 'state', category: 'category', link: 'state', source: 'title' }

export function CorrectForm({ card, categories }: { card: DoubtfulCard; categories: Array<{ slug: string; name: string }> }) {
  const uid = useId()
  const [field, setField] = useState<CorrectionField>(FIRST[card.motifs[0].key] ?? 'title')
  const l = (name: string, label: string, node: React.ReactNode) => (
    <div className="min-w-0 flex-1 basis-40">
      <label htmlFor={`${uid}-${name}`} className="t-small mb-1 block text-text-secondary">{label}</label>
      {node}
    </div>
  )
  const text = (name: string, label: string, value: string | null, more: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    l(name, label, <input id={`${uid}-${name}`} name={name} defaultValue={value ?? ''} autoComplete="off" className={input} {...more} />)

  return (
    <details className="group mt-3 rounded-2xl border border-border bg-paper">
      <summary className="t-small flex min-h-[44px] cursor-pointer items-center px-4 font-semibold text-ink">Corriger</summary>
      <form action={correctCard} className="grid gap-3 border-t border-border p-4">
        <input type="hidden" name="event" value={card.id} />
        {l(
          'field',
          'Ce que tu corriges',
          <select id={`${uid}-field`} name="field" value={field} onChange={(e) => setField(e.target.value as CorrectionField)} className={input}>
            {Object.entries(FIELD_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        )}
        <div className="flex flex-wrap gap-3">
          {field === 'title' && text('title', 'Bon titre', card.title, { maxLength: 300, required: true })}
          {field === 'date' && (
            <>
              {text('date', 'Jour', card.now.date, { type: 'date', required: true })}
              {text('time', 'Heure (vide si inconnue)', card.now.time, { type: 'time' })}
              {text('end', 'Dernier jour (période)', card.now.end, { type: 'date' })}
            </>
          )}
          {field === 'venue' && text('venue', 'Bon lieu', null, { list: 'lieux', required: true, placeholder: card.venue ?? 'Commence à écrire' })}
          {field === 'price' && (
            <>
              {text('price', 'Prix en euros (0 = gratuit)', card.now.price, { inputMode: 'decimal', required: true })}
              <label className="t-small flex min-h-[44px] items-center gap-2 self-end text-ink">
                <input type="checkbox" name="from" defaultChecked={card.now.from} className="size-5" /> C’est le prix de départ
              </label>
            </>
          )}
          {field === 'category' &&
            l(
              'category',
              'Bonne catégorie',
              <select id={`${uid}-category`} name="category" defaultValue={card.now.category ?? ''} className={input}>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>{c.name}</option>
                ))}
              </select>
            )}
          {field === 'state' &&
            l(
              'state',
              'Bon état',
              <select id={`${uid}-state`} name="state" className={input}>
                {Object.entries(STATES).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            )}
          {field === 'address' && (
            <>
              {text('address', `Adresse de ${card.venue ?? 'ce lieu'}`, card.venueAddress, { required: true })}
              {text('zip', 'Code postal', card.now.venueZip, { inputMode: 'numeric', pattern: '\\d{5}', required: true })}
            </>
          )}
        </div>
        {text('reason', 'Raison, gardée avec la correction', null, { required: true, minLength: 3, maxLength: 300, placeholder: 'Vu sur le site du lieu' })}
        <button className="t-small inline-flex min-h-[44px] items-center justify-self-start rounded-full bg-ink px-5 font-semibold text-paper hover:bg-primary-hover">Garder cette correction</button>
      </form>
    </details>
  )
}
