import { afterEach, describe, expect, it, vi } from 'vitest'
import { StaleReadError, assertFresh, keepAlive } from '../../../../packages/db/src/keep-alive'

const KEY = Symbol.for('@vercel/request-context')
const globals = globalThis as Record<symbol, unknown>
afterEach(() => { delete globals[KEY] })

describe('keepAlive', () => {
  it('retient la fonction jusqu’à la fin de la lecture', async () => {
    const waitUntil = vi.fn()
    globals[KEY] = { get: () => ({ waitUntil }) }
    let finish!: (v: string) => void
    const read = keepAlive(new Promise<string>((r) => { finish = r }))
    expect(waitUntil).toHaveBeenCalledTimes(1)
    let released = false
    const held = (waitUntil.mock.calls[0][0] as Promise<unknown>).then(() => { released = true })
    await Promise.resolve()
    expect(released).toBe(false)
    finish('ok')
    await held
    expect(await read).toBe('ok')
  })
  it('laisse l’erreur à l’appelant, sans erreur non gérée côté Vercel', async () => {
    const waitUntil = vi.fn()
    globals[KEY] = { get: () => ({ waitUntil }) }
    await expect(keepAlive(Promise.reject(new Error('base')))).rejects.toThrow('base')
    await expect(waitUntil.mock.calls[0][0]).resolves.toBeUndefined()
  })
  it('ne fait rien hors de Vercel', async () => {
    expect(await keepAlive(Promise.resolve(1))).toBe(1)
  })
})

describe('assertFresh', () => {
  it('abandonne une lecture restée trop longtemps en file', () => {
    expect(() => assertFresh(0, 6000, 6001)).toThrow(StaleReadError)
    expect(() => assertFresh(0, 6000, 6000)).not.toThrow()
  })
})
