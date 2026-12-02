import { expect, test, type Page, type TestInfo } from '@playwright/test'

test.setTimeout(90_000)
test.use({ viewport: { width: 1600, height: 1000 } })

async function capture(page: Page, testInfo: TestInfo, stem: string, quantity: number) {
  const preview = page.getByRole('region', { name: '三维预览', exact: true })
  await expect(preview.locator('canvas')).toHaveCount(1)
  await preview.screenshot({ path: testInfo.outputPath(`${stem}-hero.png`) })
  await page.getByRole('tab', { name: '装载排布' }).click()
  const layout = page.getByRole('tabpanel')
  await expect(layout.locator('.final-information-panel dl > div').filter({ hasText: /每箱数量|实际数量/ }).locator('dd')).toHaveText(`${quantity} 件`)
  await expect(layout.locator('.direction-render canvas')).toHaveCount(3)
  await page.screenshot({ path: testInfo.outputPath(`${stem}-full.png`), fullPage: true })
}

for (const { stem, quantity } of [
  { stem: 'shell-01', quantity: 1 },
  { stem: 'shell-05', quantity: 5 },
  { stem: 'shell-06', quantity: 6 },
  { stem: 'shell-auto', quantity: 12 },
]) {
  test(`shell presentation: ${stem}`, async ({ page }, testInfo) => {
    await page.goto('/')
    await page.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }).click()
    if (stem !== 'shell-auto') {
      await page.getByLabel('装载模式').selectOption('specified')
      await page.getByLabel('指定件数').fill(String(quantity))
    }
    await page.getByRole('button', { name: '生成包装方案' }).click()
    await page.getByRole('tab', { name: '尺寸明细' }).click()
    await expect(page.getByTestId('recommended-quantity')).toHaveText(`${quantity} 件`)
    await capture(page, testInfo, stem, quantity)
  })
}

test('shell presentation: six products across three layers', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }).click()
  await page.getByLabel('产品宽度').fill('250')
  await page.getByLabel('装载模式').selectOption('specified')
  await page.getByLabel('指定件数').fill('6')
  await page.locator('summary').filter({ hasText: '高级约束' }).click()
  await page.getByRole('button', { name: '展开高级设置' }).click()
  await page.getByLabel('最长边上限', { exact: true }).fill('1150')
  await page.getByLabel('短边上限', { exact: true }).fill('650')
  await page.getByLabel('外高上限').fill('1000')
  await page.getByRole('button', { name: '生成包装方案' }).click()
  await expect(page.getByRole('region', { name: '三维预览', exact: true })).toContainText('3 层 · 6 件')
  await expect(page.getByRole('region', { name: '关键输出信息' }).getByText('2*3', { exact: true })).toBeVisible()
  await capture(page, testInfo, 'shell-06-three-layers', 6)
})

for (const { stem, dimensions, outer } of [
  { stem: 'assembly-compact', dimensions: [1050, 480, 260], outer: '1075 × 505 × 290 mm' },
  { stem: 'assembly-mia', dimensions: [1248, 549, 309], outer: '1270 × 570 × 335 mm' },
  { stem: 'assembly-large', dimensions: [1400, 600, 330], outer: '1425 × 625 × 360 mm' },
] as const) {
  test(`assembly presentation: ${stem}`, async ({ page }, testInfo) => {
    await page.goto('/')
    await page.getByRole('button', { name: '总成纸箱包装' }).click()
    await page.getByLabel('产品长度').fill(String(dimensions[0]))
    await page.getByLabel('产品宽度').fill(String(dimensions[1]))
    await page.getByLabel('产品高度').fill(String(dimensions[2]))
    await page.getByRole('button', { name: '生成总成纸箱方案' }).click()
    const summary = page.getByRole('region', { name: '关键输出信息' })
    await expect(summary.locator('[data-candidate-id="new-assembly-carton-reference"]')).toHaveText('方案 01')
    await expect(summary).toContainText(outer)
    await capture(page, testInfo, stem, 1)
  })
}

for (const { stem, quantity } of [
  { stem: 'board-01', quantity: 1 },
  { stem: 'board-04', quantity: 4 },
  { stem: 'board-06', quantity: 6 },
]) {
  test(`board-box presentation: ${stem}`, async ({ page }, testInfo) => {
    await page.goto('/')
    await page.getByRole('button', { name: '围板箱包装' }).click()
    await page.getByRole('button', { name: '载入 KO11 演示参数' }).click()
    await page.getByLabel('装载模式').selectOption('specified')
    await page.getByLabel('实际产品数量').fill(String(quantity))
    await page.getByRole('button', { name: '生成围板箱方案' }).click()
    await expect(page.locator('.board-box-scene-heading p')).toContainText(`${quantity} 件`)
    await capture(page, testInfo, stem, quantity)
  })
}
