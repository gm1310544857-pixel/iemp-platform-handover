import { expect, test } from '@playwright/test'

for (const [module, demo, generate] of [
  ['Shell Carton Packaging', 'Load MIA shell reference dimensions', 'Generate packaging plan'],
  ['Assembly Carton Packaging', 'Load MIA assembly reference dimensions', 'Generate assembly carton plan'],
  ['Pallet Box Packaging', 'Load KO11 demo parameters', 'Generate pallet box plan'],
]) {
  test(`${module} renders generated results and the expanded 3D preview in English`, async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Switch to English' }).click()
    await page.getByRole('button', { name: module, exact: true }).click()
    await page.getByRole('button', { name: demo }).click()
    await page.getByRole('button', { name: generate, exact: true }).click()
    await expect(page.getByRole('region', { name: 'Key output information' })).toBeVisible()
    for (const tab of await page.getByRole('tab').all()) {
      await tab.click()
      await expect(page.getByRole('tabpanel')).not.toContainText(/\p{Script=Han}/u)
    }

    await page.getByRole('button', { name: 'Expand preview' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('canvas')).toBeVisible()
    await expect(dialog).not.toContainText(/\p{Script=Han}/u)
    await dialog.getByRole('button', { name: 'Annotations' }).click()
    await expect(dialog).not.toContainText(/\p{Script=Han}/u)
    await dialog.getByRole('button', { name: 'Close preview' }).click()
  })
}
