import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'

vi.mock('@/lib/supabase/middleware', () => ({ updateSession: vi.fn(async () => new Response('session')) }))
import { config, middleware } from '../middleware'

const url = (p: string) => `https://www.panameclub.fr${p}`
const matches = (p: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: url(p) })
const call = (p: string, ua: string) => middleware(new NextRequest(url(p), { headers: { 'user-agent': ua } }))

describe('middleware', () => {
  it('voit les listes et les pages de membre, pas le reste', () => {
    for (const p of ['/agenda', '/agenda?cat=concerts', '/agenda/2027-01', '/ce-soir?arr=11', '/gratuit', '/compte', '/api/me/picks']) expect(matches(p), p).toBe(true)
    for (const p of ['/', '/evenements/x', '/api/events?limit=1', '/newsletter', '/agendas']) expect(matches(p), p).toBe(false)
  })
  it('refuse le robot sur une page filtrée, laisse passer le visiteur', async () => {
    expect((await call('/agenda?cat=concerts', 'GPTBot/1.2')).status).toBe(403)
    expect((await call('/agenda', 'GPTBot/1.2')).status).toBe(200)
    expect((await call('/agenda?cat=concerts', 'Mozilla/5.0 Safari/605.1')).status).toBe(200)
  })
  it('garde la session des pages de membre', async () => {
    expect(await (await call('/compte', 'Mozilla/5.0')).text()).toBe('session')
  })
})
