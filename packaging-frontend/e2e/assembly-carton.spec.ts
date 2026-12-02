import { expect, test } from '@playwright/test'

test('user calculates the MIA reference carton in the second module', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '总成纸箱包装' }).click()
  await page.getByRole('button', { name: '载入 MIA 总成参考尺寸' }).click()
  await page.getByRole('button', { name: '生成总成纸箱方案' }).click()
  await page.getByRole('tab', { name: '尺寸明细' }).click()

  await expect(page.getByRole('heading', { name: '总成纸箱包装推荐结果' })).toBeVisible()
  await expect(page.getByText('新推荐总成纸箱', { exact: true })).toBeVisible()
  await expect(page.getByTestId('assembly-outer-dimensions')).toHaveText('1270 × 570 × 335 mm')
  await expect(page.getByText('待确认事项', { exact: true })).toHaveCount(0)
  await page.getByRole('tab', { name: '约束校验' }).click()
  await expect(page.getByRole('region', { name: '工程提示' })).toContainText('本方案仅完成纸箱尺寸计算。内部支撑、零件避让、实际装箱及包装防护能力不在本版本验证范围内。')
})

test('custom six-direction gaps immediately update the carton reference dimensions', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '总成纸箱包装' }).click()
  await page.getByRole('button', { name: '载入 MIA 总成参考尺寸' }).click()
  const gapGroup = page.locator('.parameter-group').filter({ has: page.getByLabel('前侧预留距离') })
  for (const [label, value] of [['前侧预留距离', '10'], ['后侧预留距离', '15'], ['左侧预留距离', '12'], ['右侧预留距离', '12'], ['下方预留距离', '20'], ['上方预留距离', '25']]) {
    if (await gapGroup.getAttribute('open') === null) await gapGroup.locator('summary').click()
    await page.getByLabel(label).fill(value)
  }

  await expect(page.getByLabel('间隙方案')).toHaveCount(0)
  await page.getByRole('tab', { name: '尺寸明细' }).click()
  await expect(page.getByTestId('assembly-required-inner-dimensions')).toHaveText('1275 × 575 × 355 mm')
  await expect(page.getByTestId('assembly-outer-dimensions')).toHaveText('1290 × 590 × 370 mm')
  await expect(page.getByText('新推荐总成纸箱', { exact: true })).toBeVisible()
})

test('carton follows a smaller product and recalculates after a dimension change', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '总成纸箱包装' }).click()
  await page.getByLabel('产品长度').fill('897')
  await page.getByLabel('产品宽度').fill('543')
  await page.getByLabel('产品高度').fill('305')
  await page.getByRole('tab', { name: '尺寸明细' }).click()
  await expect(page.getByTestId('assembly-required-inner-dimensions')).toHaveText('905 × 550 × 320 mm')
  await expect(page.getByTestId('assembly-outer-dimensions')).toHaveText('920 × 565 × 335 mm')
  await page.getByLabel('产品长度').fill('900')
  await expect(page.getByTestId('assembly-outer-dimensions')).toHaveText('925 × 565 × 335 mm')
})
