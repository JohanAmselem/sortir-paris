import { describe, expect, it } from 'vitest'
import { sitePath } from './use-site-path'

describe('chemin du site', () => {
  it('l’accueil a un seul nom, même régénéré par Vercel', () => {
    expect(sitePath('/index')).toBe('/')
    expect(sitePath('/')).toBe('/')
    expect(sitePath(null)).toBe('/')
    expect(sitePath('/agenda')).toBe('/agenda')
  })
})
