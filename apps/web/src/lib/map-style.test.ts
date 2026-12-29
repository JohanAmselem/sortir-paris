import { describe, expect, it } from 'vitest'
import { inFrench } from './map-style'

describe('libellés de la carte', () => {
  it('prend le nom français, puis le nom d’origine', () => {
    expect(inFrench(['coalesce', ['get', 'name_en'], ['get', 'name']])).toEqual(['coalesce', ['get', 'name_fr'], ['get', 'name']])
  })
  it('garde ce qui n’est pas un nom de lieu', () => {
    expect(inFrench(['get', 'ref'])).toEqual(['get', 'ref'])
    expect(inFrench('abc')).toBe('abc')
  })
})
