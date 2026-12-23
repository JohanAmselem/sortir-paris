import { describe, expect, it } from 'vitest'
import { isRefusedCrawl } from './robots-guard'

const q = (s: string) => new URLSearchParams(s)
const GPT = 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)'
const META = 'meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)'
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

describe('isRefusedCrawl', () => {
  it('refuse les pages filtrées aux robots', () => {
    expect(isRefusedCrawl(GPT, q('cat=concerts&arr=11'))).toBe(true)
    expect(isRefusedCrawl(META, q('q=jazz'))).toBe(true)
  })
  it('laisse les robots lire les pages sans filtre', () => {
    expect(isRefusedCrawl(GPT, q(''))).toBe(false)
    expect(isRefusedCrawl('Googlebot/2.1', q('utm_source=x&fbclid=1'))).toBe(false)
  })
  it('ne gêne ni les visiteurs ni les aperçus de liens', () => {
    expect(isRefusedCrawl(CHROME, q('cat=concerts'))).toBe(false)
    expect(isRefusedCrawl(null, q('cat=concerts'))).toBe(false)
    expect(isRefusedCrawl('facebookexternalhit/1.1', q('cat=concerts'))).toBe(false)
    expect(isRefusedCrawl('WhatsApp/2.23', q('cat=concerts'))).toBe(false)
  })
})
