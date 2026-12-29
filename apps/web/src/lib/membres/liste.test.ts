import { describe, expect, it } from 'vitest'
import { dayText, filterMembers, shortName, type Member } from './liste'

const NOW = new Date('2026-12-29T20:00:00Z')
const m = (over: Partial<Member>): Member => ({ id: over.email ?? 'x', name: 'Camille D.', email: 'camille@exemple.test', joinedAt: '2026-12-28T10:00:00Z', seenAt: null, saved: 0, follows: 0, letter: false, ...over })

describe('liste des membres', () => {
  it('montre le prénom et une initiale, jamais le nom entier', () => {
    expect(shortName('Camille Durand', 'c@exemple.test')).toBe('Camille D.')
    expect(shortName('Jean Paul de la Tour', 'c@exemple.test')).toBe('Jean T.')
    expect(shortName('  Sacha ', 'c@exemple.test')).toBe('Sacha')
    expect(shortName('Éric Élan', 'c@exemple.test')).toBe('Éric É.')
    expect(shortName(null, 'noa.b@exemple.test')).toBe('noa.b')
    expect(shortName('Lou 🎷', 'c@exemple.test')).toBe('Lou')
  })

  it('cherche sans accent, par prénom ou par e-mail, et filtre', () => {
    const list = [m({ email: 'a@exemple.test', name: 'Éric É.' }), m({ email: 'b@exemple.test', letter: true, joinedAt: '2026-12-01T10:00:00Z' })]
    expect(filterMembers(list, 'eric', 'tous', NOW)).toHaveLength(1)
    expect(filterMembers(list, 'B@EXEMPLE', 'tous', NOW)[0].email).toBe('b@exemple.test')
    expect(filterMembers(list, '', 'semaine', NOW).map((x) => x.email)).toEqual(['a@exemple.test'])
    expect(filterMembers(list, '', 'lettre', NOW).map((x) => x.email)).toEqual(['b@exemple.test'])
    expect(filterMembers(list, 'eric', 'lettre', NOW)).toEqual([])
  })

  it('dit les jours à l’heure de Paris', () => {
    expect(dayText('2026-12-29T08:00:00Z', NOW)).toBe('aujourd’hui')
    expect(dayText('2026-12-28T23:30:00Z', NOW)).toBe('aujourd’hui') // 0 h 30 à Paris, le 29
    expect(dayText('2026-12-28T10:00:00Z', NOW)).toBe('hier')
    expect(dayText('2026-12-24T10:00:00Z', NOW)).toBe('24 déc.')
  })
})
