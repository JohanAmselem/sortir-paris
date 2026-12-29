import { describe, expect, it } from 'vitest'
import { LOCAL_SAVES_MAX, dropLocalSaves, readLocalSaves, writeLocalSave } from './local-saves'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
function store(full = false) {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('QuotaExceededError')
      m.set(k, v)
    },
    removeItem: (k: string) => void m.delete(k),
  }
}

describe('garder sans compte (MES-001)', () => {
  it('garde, retrouve, retire', () => {
    const s = store()
    expect(writeLocalSave(s, id(1), true)).toBe(true)
    expect(writeLocalSave(s, id(2), true)).toBe(true)
    expect(writeLocalSave(s, id(1), true)).toBe(true)
    expect(readLocalSaves(s)).toEqual([id(2), id(1)])
    writeLocalSave(s, id(2), false)
    expect(readLocalSaves(s)).toEqual([id(1)])
  })
  it('ne dit jamais « gardé » quand le navigateur refuse', () => {
    expect(writeLocalSave(store(true), id(1), true)).toBe(false)
    expect(writeLocalSave(store(), 'pas-un-identifiant', true)).toBe(false)
  })
  it('un contenu abîmé est ignoré, la liste est bornée', () => {
    const s = store()
    s.setItem('pc_gardees', '{oups')
    expect(readLocalSaves(s)).toEqual([])
    s.setItem('pc_gardees', JSON.stringify([id(1), 4, null, '<script>', id(1)]))
    expect(readLocalSaves(s)).toEqual([id(1)])
    for (let i = 0; i < LOCAL_SAVES_MAX + 5; i++) writeLocalSave(s, id(i + 10), true)
    expect(readLocalSaves(s)).toHaveLength(LOCAL_SAVES_MAX)
  })
  it('à la connexion, retire seulement ce que le compte a reçu', () => {
    const s = store()
    writeLocalSave(s, id(1), true)
    const sent = readLocalSaves(s)
    writeLocalSave(s, id(2), true) // gardée dans un autre onglet pendant l'envoi
    dropLocalSaves(s, sent)
    expect(readLocalSaves(s)).toEqual([id(2)])
  })
})
