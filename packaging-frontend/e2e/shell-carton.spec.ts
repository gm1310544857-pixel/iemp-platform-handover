import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('user creates, compares and exports a shell carton plan', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }).click()
  await page.getByLabel('装载模式').selectOption('specified')
  await page.getByLabel('指定件数').fill('5')
  await page.getByRole('button', { name: '生成包装方案' }).click()
  await expect(page.getByRole('region', { name: '壳体纸箱包装最终展示' })).toBeVisible()
  await expect(page.getByText('查看三维操作与三视图工程图')).toHaveCount(0)
  await expect(page.getByText('查看坐标示意')).toHaveCount(0)
  const actions = page.getByRole('group', { name: '结果操作' })
  const id = await page.getByTestId('selected-candidate-id').getAttribute('data-candidate-id')
  expect(id).toMatch(/^S\d+$/)
  const [json] = await Promise.all([page.waitForEvent('download'), actions.getByRole('button', { name: '导出 JSON' }).click()])
  expect(json.suggestedFilename()).toBe(`${id}-包装方案.json`)
  const payload = JSON.parse(await readFile((await json.path())!, 'utf8'))
  expect(payload.candidate.id).toBe(id)
  expect(payload.candidate.quantity).toBe(5)

  const [csv] = await Promise.all([page.waitForEvent('download'), actions.getByRole('button', { name: '导出 CSV' }).click()])
  expect(csv.suggestedFilename()).toBe('候选包装方案.csv')
  expect(await readFile((await csv.path())!, 'utf8')).toContain(`"${id}"`)

  await page.evaluate(() => { window.print = () => { document.body.dataset.printRequested = 'true' } })
  await actions.getByRole('button', { name: '打印报告' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-print-requested', 'true')
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByTestId('printable-report')).toBeVisible()
  await expect(actions).toBeHidden()
  await expect(page.getByTestId('printable-report')).toContainText(id)
})

test('six-piece MIA candidates exclude flat stacks', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }).click()
  await page.getByLabel('装载模式').selectOption('specified')
  await page.getByLabel('指定件数').fill('6')
  await page.getByRole('button', { name: '生成包装方案' }).click()

  const rows = page.getByRole('table', { name: '壳体纸箱候选方案' }).getByRole('row')
  await expect(rows.filter({ hasText: '6 件 · 1 层' }).filter({ hasText: 'LHW+' })).toBeVisible()
  await expect(rows.filter({ hasText: /6 件 · [23] 层/ }).filter({ hasText: /(?:LWH|WLH)\+/ })).toHaveCount(0)
})

test('user recalculates an automatic plan after changing a carton-coordinate gap', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }).click()
  await page.getByLabel('装载模式').selectOption('automatic')
  await page.locator('.parameter-group').filter({ hasText: '六方向预留' }).locator('summary').click()
  await page.getByLabel('上方预留距离').fill('60')
  await page.locator('.parameter-group').filter({ hasText: '尺寸上限、搜索与评分' }).locator('summary').click()
  await page.getByRole('button', { name: '展开高级设置' }).click()
  await page.getByLabel('搜索预算').fill('10')
  await page.getByRole('button', { name: '生成包装方案' }).click()
  await page.getByRole('tab', { name: '尺寸明细' }).click()
  await expect(page.getByText('推荐壳体纸箱包装方案')).toBeVisible()
  await expect(page.getByRole('tabpanel').getByText('已搜索范围内的推荐方案', { exact: true })).toBeVisible()
  await expect(page.getByRole('tabpanel').getByText(/^搜索状态：/)).toHaveCount(0)
  await expect(page.getByTestId('selected-candidate-id')).not.toBeEmpty()
  await expect(page.getByRole('region', { name: '壳体纸箱包装最终展示' })).toBeVisible()
})

test('user sees the six-direction rectangular clearance guide without adjacent-gap inputs', async ({ page }) => {
  await page.goto('/')
  await page.locator('.parameter-group').filter({ hasText: '六方向预留' }).locator('summary').click()

  await expect(page.getByTestId('six-direction-clearance-guide')).toBeVisible()
  await expect(page.getByRole('img', { name: '壳体纸箱预留距离三维示意图' })).toBeVisible()
  await expect(page.getByLabel('前侧预留距离')).toBeVisible()
  await expect(page.getByLabel('下方预留距离')).toBeVisible()
  await expect(page.getByLabel('前后相邻间隙')).toHaveCount(0)
})
