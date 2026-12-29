import { expect, test, type Page } from '@playwright/test'

/** Phrases tapées comme on parle : ce qui est compris s'affiche, et se retire. */
const understood = (page: Page, label: string) => page.locator('main').getByRole('link', { name: label }).first()

test('jour, lieu, prix : chaque critère compris a son étiquette', async ({ page }) => {
  await page.goto('/agenda?q=' + encodeURIComponent('théâtre 11e moins de 20 euros'))
  for (const label of ['théâtre', '11e arrondissement', '20 € maximum']) await expect(understood(page, label)).toBeVisible()
  await understood(page, '11e arrondissement').click()
  await expect(understood(page, '20 € maximum')).toBeVisible()
  await expect(page.locator('main').getByRole('link', { name: '11e arrondissement' })).toHaveCount(0)
})

test('heure et station, sans jour : les 7 prochains jours, et c’est dit', async ({ page }) => {
  await page.goto('/agenda?q=' + encodeURIComponent('après 22 h près de Bastille'))
  await expect(understood(page, 'après 22 h')).toBeVisible()
  await expect(understood(page, 'à moins de 1,5 km de Bastille')).toBeVisible()
  await expect(page.getByText('Pas de jour indiqué')).toBeVisible()
})

test('faute de frappe : corrigée, et on peut garder son mot', async ({ page }) => {
  await page.goto('/agenda?q=consert')
  await expect(page.getByText('Résultats pour « concert »')).toBeVisible()
  await page.getByRole('link', { name: 'Garder « consert »' }).click()
  await expect(page).toHaveURL(/raw=1/)
  await expect(page.getByText('Résultats pour « concert »')).toHaveCount(0)
})

test('un âge ou une lettre seule : pas pris en compte, et c’est dit', async ({ page }) => {
  await page.goto('/agenda?q=' + encodeURIComponent('enfant 6 ans dimanche'))
  await expect(page.getByText('Pas pris en compte')).toBeVisible()
  await expect(understood(page, 'en famille')).toBeVisible()
  await page.goto('/agenda?q=M')
  await expect(page.getByText('Il faut au moins deux lettres.')).toBeVisible()
})

test('« Carte » garde le jour et les filtres, « Agenda » les rend', async ({ page }) => {
  await page.goto('/ce-soir?free=1')
  // La barre du bas sur téléphone, celle de l’en-tête sur ordinateur (le pied de page a aussi un lien « Agenda »).
  const nav = page.locator('nav[aria-label^="Navigation"]:visible')
  await nav.getByRole('link', { name: 'Carte', exact: true }).click()
  await expect(page).toHaveURL(/\/carte\?/)
  expect(new URL(page.url()).searchParams.get('when')).toBe('tonight')
  expect(new URL(page.url()).searchParams.get('free')).toBe('1')
  await nav.getByRole('link', { name: 'Agenda', exact: true }).click()
  await expect(page).toHaveURL(/\/ce-soir\?free=1$/)
})
