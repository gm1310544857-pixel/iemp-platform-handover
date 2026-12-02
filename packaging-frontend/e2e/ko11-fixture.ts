import type { Page } from '@playwright/test'

export async function selectFourPieceKo11Plan(page: Page) {
  await page.getByRole('button', { name: '载入 KO11 演示参数' }).click()
  await page.getByLabel('装载模式').selectOption('specified')
  await page.getByLabel('实际产品数量').fill('4')
  await page.getByRole('button', { name: '生成围板箱方案' }).click()
  await page.getByRole('tab', { name: '候选方案' }).click()
  const row = page.locator('tr[data-candidate-id="WB-05-90deg-2installedL-4Q"]')
  await row.getByRole('button', { name: '选择候选' }).click()
}
