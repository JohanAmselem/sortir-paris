import { describe, expect, it, vi } from 'vitest'
import { checkHomeDay, homeDayIn } from './home-day'

const page = (day: string) => `<div class="pb-6" data-jour="${day}">Ce soir</div>`
const at = (iso: string) => () => new Date(iso)

describe('l’accueil à minuit', () => {
  it('lit le jour écrit dans la page', () => {
    expect(homeDayIn(page('2026-12-29 nuit'))).toBe('2026-12-29 nuit')
    expect(homeDayIn('<div>')).toBeNull()
  })
  it('ne fait rien quand la date est juste', async () => {
    const rebuild = vi.fn(async () => {})
    expect(await checkHomeDay(async () => page('2026-12-29 nuit'), rebuild, at('2026-12-28T23:05:00Z'))).toMatchObject({ ok: true, rebuilt: false })
    expect(rebuild).not.toHaveBeenCalled()
  })
  it('refait la page de la veille, et le dit', async () => {
    let day = '2026-12-28'
    const r = await checkHomeDay(async () => page(day), async () => void (day = '2026-12-29 nuit'), at('2026-12-28T23:05:00Z'))
    expect(r).toEqual({ ok: true, shown: '2026-12-28', expected: '2026-12-29 nuit', rebuilt: true })
  })
  it('signale un échec si la page reste ancienne', async () => {
    expect((await checkHomeDay(async () => page('2026-12-28'), async () => {}, at('2026-12-28T23:05:00Z'))).ok).toBe(false)
  })
  it('l’heure d’été ne décale rien', async () => {
    expect((await checkHomeDay(async () => page('2026-07-14 nuit'), async () => {}, at('2026-07-13T22:05:00Z'))).ok).toBe(true)
  })
})
