import { expect, test, type Page } from '@playwright/test'

/** PUB-001 et PUB-002 : à lancer sur une base où `app_flags.pub_juno` est allumé ; sinon tout est passé. */
const all = (page: Page) => page.locator('[data-juno]')
/** La bande fine sous le menu. */
const top = (page: Page) => page.locator('[data-juno-haut]')
/** Les pubs plus bas : affiche ou bande dans la liste. */
const ads = (page: Page) => page.locator('[data-juno]:not([data-juno-haut])')
const hiddenFor = (days: number) => `localStorage.setItem('paname:pubs-masquees', String(Date.now() - ${days} * 86400000))`

// Sur une base figée, le navigateur prend l'heure du site de test : sinon l'accueil se croit de la veille et se recharge.
test.beforeEach(async ({ page }) => {
  if (process.env.E2E_NOW) await page.clock.setFixedTime(new Date(process.env.E2E_NOW))
})

async function openHome(page: Page) {
  await page.goto('/')
  const on = await ads(page).waitFor({ timeout: 5000 }).then(() => true, () => false)
  test.skip(!on, 'pubs éteintes dans cette base')
}

test('en bas de l’accueil, une affiche : dite « Publicité », vers Juno', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => r.url().includes('wearejuno') && outside.push(r.url()))
  await openHome(page)
  await expect(ads(page)).toHaveCount(1)
  await ads(page).scrollIntoViewIfNeeded()
  await expect(ads(page).getByText('Publicité', { exact: true })).toBeVisible()
  await expect(ads(page).getByText('Juno', { exact: false }).first()).toBeVisible()
  const link = ads(page).getByRole('link')
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.wearejuno\.fr\//)
  await expect(link).toHaveAttribute('rel', /sponsored/)
  await expect.poll(() => ads(page).locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  // Juno ne reçoit rien avant le clic.
  expect(outside).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
})

test('dans la liste de Ce soir et Agenda : au plus une, après la 12e sortie, jamais dans une recherche', async ({ page }) => {
  await openHome(page)
  for (const path of ['/ce-soir', '/agenda']) {
    await page.goto(path)
    const rows = page.locator('main section > ul > li')
    if ((await rows.locator('article').count()) < 20) continue
    await expect(ads(page)).toHaveCount(1)
    const place = await rows.evaluateAll((all) => all.findIndex((li) => li.querySelector('[data-juno]')))
    expect(place).toBe(12)
    await page.getByRole('button', { name: 'Voir plus' }).click({ timeout: 3000 }).catch(() => {})
    await expect(ads(page)).toHaveCount(1)
  }
  await page.goto('/agenda?q=concert')
  await expect(page.locator('main article:visible').first()).toBeVisible()
  await expect(all(page)).toHaveCount(0)
})

test('ailleurs, aucune', async ({ page }) => {
  await openHome(page)
  for (const path of ['/ce-week-end', '/gratuit', '/categories/concerts', '/lieux', '/trois-choix', '/mes-sorties', '/login', '/alertes-concerts', '/newsletter', '/confidentialite']) {
    await page.goto(path)
    await expect(page.locator('h1').first()).toBeVisible()
    await expect(all(page)).toHaveCount(0)
  }
})

test('une fiche de concert parle d’événements, pas de mariage', async ({ page }) => {
  await openHome(page)
  await page.goto('/categories/concerts')
  await page.locator('main article h3 a:visible').first().click()
  await expect(page).toHaveURL(/\/evenements\//)
  await expect(ads(page)).toHaveAttribute('data-juno', 'fete')
  await expect(ads(page).getByText('Un événement à fêter ?').first()).toBeAttached()
  // Une exposition va avec Le Studio.
  await page.goto('/categories/expos')
  await page.locator('main article h3 a:visible').first().click()
  await expect(ads(page)).toHaveAttribute('data-juno', 'studio')
})

test('la croix les masque toutes, partout, pendant 30 jours', async ({ page }) => {
  await openHome(page)
  await ads(page).getByRole('button', { name: 'Masquer les publicités' }).click()
  await expect(all(page)).toHaveCount(0)
  await expect(page.getByText('Publicités masquées pendant 30 jours.')).toBeFocused()
  for (const path of ['/', '/ce-soir', '/agenda']) {
    await page.goto(path)
    await expect(page.locator('h1').first()).toBeVisible()
    await page.waitForTimeout(500)
    await expect(all(page)).toHaveCount(0)
  }
  // Trente jours plus tard, elles reviennent.
  await page.evaluate(() => localStorage.setItem('paname:pubs-masquees', String(Date.now() - 31 * 86_400_000)))
  await page.goto('/')
  await expect(all(page)).toHaveCount(2)
})

test('en haut : une bande fine sous le menu, qui part avec la page et ne répète pas celle du bas', async ({ page }) => {
  await openHome(page)
  for (const path of ['/', '/ce-soir', '/agenda']) {
    await page.goto(path)
    await expect(top(page)).toHaveCount(1)
    await expect(top(page).getByText('Publicité')).toBeVisible()
    const [bar, menu] = [await top(page).boundingBox(), await page.locator('header').first().boundingBox()]
    expect(Math.abs(bar!.y - (menu!.y + menu!.height))).toBeLessThanOrEqual(1)
    expect(bar!.height).toBeLessThanOrEqual(60)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
    if (await ads(page).count()) expect(await ads(page).getAttribute('data-juno')).not.toBe(await top(page).getAttribute('data-juno'))
    await page.evaluate(() => window.scrollTo(0, 600))
    await expect(top(page)).not.toBeInViewport()
  }
  // La première sortie de l'accueil reste lisible en entier au téléphone (ACC-004).
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const card = await page.locator('main article').first().boundingBox()
  expect(card!.y + card!.height).toBeLessThanOrEqual(844 - 64)
})

test('en haut d’une fiche, la même pub qu’en bas : celle qui va avec la sortie', async ({ page }) => {
  await openHome(page)
  await page.goto('/categories/expos')
  await page.locator('main article h3 a:visible').first().click()
  await expect(page).toHaveURL(/\/evenements\//)
  await expect(top(page)).toHaveAttribute('data-juno', 'studio')
  await expect(ads(page)).toHaveAttribute('data-juno', 'studio')
})

test('la croix du haut masque aussi celles du bas ; ensuite, la bande ne prend jamais de place', async ({ page }) => {
  await openHome(page)
  await top(page).getByRole('button', { name: 'Masquer les publicités' }).click()
  await expect(all(page)).toHaveCount(0)
  await expect(page.getByText('Publicités masquées pendant 30 jours.')).toBeFocused()
  await page.addInitScript(hiddenFor(1))
  // Même sans attendre React : la page servie la cache avant le premier affichage.
  await page.route('**/_next/static/chunks/**', (r) => r.abort())
  for (const path of ['/', '/ce-soir']) {
    await page.goto(path)
    await expect(page.locator('h1').first()).toBeVisible()
    await expect(top(page)).toBeHidden()
  }
})
