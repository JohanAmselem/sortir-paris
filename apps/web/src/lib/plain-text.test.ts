import { describe, expect, it } from 'vitest'
import { plainText } from './plain-text'

describe('plainText', () => {
  it.each([
    ['### **Découvrez l’équitation à votre rythme !** Envie de monter **à utiliser librement** ?', 'Découvrez l’équitation à votre rythme ! Envie de monter à utiliser librement ?'],
    ['Voir [la billetterie](https://exemple.fr/a_b) ou *sur place*', 'Voir la billetterie ou sur place'],
    ['Tarif 5 * 3 = 15, n° #12 et snake_case_ok', 'Tarif 5 * 3 = 15, n° #12 et snake_case_ok'],
    ['[Complet] à 20 h', '[Complet] à 20 h'],
    ['1\\. Échauffement', '1. Échauffement'],
    [null, null],
  ])('%s', (raw, out) => expect(plainText(raw)).toBe(out))
})
