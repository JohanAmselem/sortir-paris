/** La page Membres refuse tout le monde sauf l'administrateur, et n'a alors rien lu. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const seen = vi.hoisted(() => ({ user: null as null | { email: string; email_confirmed_at: string | null }, reads: 0 }))
vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => { throw new Error(`redirect:${to}`) },
  notFound: () => { throw new Error('introuvable') },
}))
vi.mock('@/lib/member/api', () => ({ getSessionUser: async () => seen.user }))
vi.mock('@/lib/membres/data', () => ({ loadMembers: async () => (seen.reads++, { total: 0, members: [] }) }))
vi.mock('@/components/events/blocks', () => ({ DataUnavailable: () => null }))
vi.mock('@/app/admin/membres/view', () => ({ MembersView: () => null }))

describe('verrou de la page Membres', () => {
  beforeEach(() => { seen.reads = 0 })
  const open = async () => (await import('@/app/admin/membres/page')).default()

  it('un visiteur part se connecter', async () => {
    seen.user = null
    await expect(open()).rejects.toThrow('redirect:/login?next=%2Fadmin%2Fmembres')
    expect(seen.reads).toBe(0)
  })
  it('un autre compte trouve la page introuvable, et aucun nom n’est lu', async () => {
    seen.user = { email: 'quelquun@exemple.test', email_confirmed_at: '2026-12-01T00:00:00Z' }
    await expect(open()).rejects.toThrow('introuvable')
    expect(seen.reads).toBe(0)
  })
  it('jamais mise en cache, absente de Google', async () => {
    const page = await import('@/app/admin/membres/page')
    expect(page.dynamic).toBe('force-dynamic')
    expect(page.metadata.robots).toEqual({ index: false, follow: false })
  })
})
