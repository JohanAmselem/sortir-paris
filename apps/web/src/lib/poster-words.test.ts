import { describe, expect, it } from 'vitest'
import { posterWords, wordSize } from './poster-words'

describe('affiche sans photo', () => {
  it('garde deux mots utiles et entiers', () => {
    expect(posterWords('Croisière Dîner - 20H30 - Croisière Diner sur la Seine')).toEqual(['Croisière', 'Dîner'])
    expect(posterWords('Clément Naslin dans Naufrage affectif !')).toEqual(['Clément', 'Naslin'])
    expect(posterWords('« Le Lac des cygnes »')).toEqual(['cygnes'])
    expect(posterWords('1984')).toEqual(['1984'])
    expect(posterWords('M')).toEqual(['M'])
    expect(posterWords('')).toEqual([])
  })
  it('un mot plus long est plus petit', () => {
    expect(wordSize('Dîner')).toBeGreaterThan(wordSize('Croisière'))
    expect(wordSize('Croisière') * 0.62 * 9).toBeLessThanOrEqual(100)
  })
})
