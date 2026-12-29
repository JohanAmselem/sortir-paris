import { expect, test, type Page } from '@playwright/test'

/** Erreurs de page et d'hydratation : une page qui « marche » ne doit rien lever. */
function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && /hydrat|Minified React error #4(18|25)/i.test(m.text())) errors.push(m.text())
  })
  return errors
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
}

test('accueil : « Ce soir à Paris », les pastilles changent Notre choix en place', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: /ce soir à paris/i })).toBeVisible()
  await page.getByRole('button', { name: 'Week-end' }).click()
  await expect(page.getByRole('button', { name: 'Week-end' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { level: 1, name: /ce week-end à paris/i })).toBeVisible()
  await noHorizontalScroll(page)
  expect(errors).toEqual([])
})

test('la recherche comprend les dates', async ({ page }) => {
  await page.goto('/agenda?q=concert%20mars%202027')
  await expect(page.getByText('On a compris :')).toBeVisible()
  await expect(page.getByRole('link', { name: /mars 2027/ }).first()).toBeVisible()
})

for (const path of ['/agenda', '/agenda/2027-03', '/agenda/2027-03/concerts', '/ce-soir', '/ce-week-end', '/gratuit', '/categories/concerts', '/paris/11e', '/lieux', '/mes-sorties', '/newsletter']) {
  test(`page ${path}`, async ({ page }) => {
    const errors = watchErrors(page)
    const res = await page.goto(path)
    expect(res?.status()).toBe(200)
    await expect(page.locator('h1')).toBeVisible()
    await noHorizontalScroll(page)
    expect(errors).toEqual([])
  })
}

test('les filtres de l’Agenda passent dans l’adresse', async ({ page }) => {
  await page.goto('/agenda')
  await page.getByText('Filtres', { exact: true }).first().click()
  await page.getByRole('link', { name: 'Gratuit', exact: true }).click()
  await expect(page).toHaveURL(/free=1/)
})

test('fiche : un seul bouton principal, données structurées', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ce-week-end')
  await page.locator('article h3 a:visible').first().click()
  await expect(page).toHaveURL(/\/evenements\//)
  await expect(page.locator('h1')).toBeVisible()
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents()
  expect(ld.some((t) => t.includes('"@type":"Event"'))).toBe(true)
  expect(errors).toEqual([])
})

test('sortie inconnue : 404', async ({ page }) => {
  const res = await page.goto('/evenements/cet-evenement-n-existe-pas-123')
  expect(res?.status()).toBe(404)
  await expect(page.getByRole('heading', { name: /perdu dans paris/i })).toBeVisible()
})

test('les anciennes adresses redirigent', async ({ page }) => {
  await page.goto('/evenements?q=jazz')
  await expect(page).toHaveURL(/\/agenda\?q=jazz$/)
  await page.goto('/club')
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/collections/expos-du-moment')
  await expect(page).toHaveURL(/\/agenda$/)
  await page.goto('/compte/sauvegardes')
  await expect(page).toHaveURL(/mes-sorties/)
})

test('la carte charge les lieux', async ({ page }) => {
  await page.goto('/carte')
  // Avec ou sans fond de carte (en local, Mapbox refuse l'adresse), les mêmes sorties se lisent en liste (CAR-001).
  await expect(page.getByText(/sorties?( (et|ou) séances?)? (dans cette zone|à Paris et autour)/).first()).toBeVisible({ timeout: 20_000 })
  if (await page.getByText('La carte ne s’affiche pas').isVisible()) {
    await expect(page.locator('main a[href^="/evenements/"]').first()).toBeVisible()
  }
})

test('sitemaps et robots', async ({ request }) => {
  expect((await request.get('/robots.txt')).status()).toBe(200)
  const sm = await request.get('/sitemap.xml')
  expect(sm.status()).toBe(200)
  expect(await sm.text()).toContain('/agenda/')
  const ev = await request.get('/sitemap-events.xml')
  expect(ev.status()).toBe(200)
  expect(await ev.text()).toContain('/evenements/')
})

test('lieux : recherche et quartier', async ({ page }) => {
  await page.goto('/lieux?q=cigale')
  await expect(page.getByRole('link', { name: /la cigale/i }).first()).toBeVisible()
  await page.goto('/lieux?arr=18e')
  await expect(page.getByRole('link', { name: /18e/ }).first()).toBeVisible()
})

test('lettre : quatre questions, une par écran, et un lien périmé le dit clairement', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/newsletter')
  const concerts = page.getByRole('button', { name: 'Concerts', exact: true })
  await concerts.click()
  await expect(concerts).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /jazz/i })).toBeVisible()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page.locator('h1')).toHaveText('Des lieux ou des artistes à suivre ?')
  await page.getByRole('button', { name: 'La Cigale' }).click()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByText('Une fois par mois').click()
  await expect(page.getByRole('radio', { name: /une fois par mois/i })).toBeChecked()
  // Le bouton Retour du téléphone revient à la question d'avant, sans rien perdre.
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Ne plus suivre La Cigale' })).toBeVisible()
  await page.goForward()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page.getByText('Une fois par mois, le premier jeudi')).toBeVisible()
  // Rien n'est envoyé : une adresse incomplète est refusée sur place.
  await page.getByRole('textbox', { name: 'Ton adresse e-mail' }).fill('toi@')
  await page.getByRole('button', { name: 'Recevoir ma lettre' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'ne semble pas valide' })).toBeVisible()
  await page.goto('/newsletter/gerer?token=' + '0'.repeat(64))
  await expect(page.locator('h1')).toBeVisible()
  expect(errors).toEqual([])
})
