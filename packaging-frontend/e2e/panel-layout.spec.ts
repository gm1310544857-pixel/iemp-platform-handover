import { expect, test, type Page } from '@playwright/test'

async function expectWorkbenchLayout(page: Page) {
  await expect(page.getByRole('tab', { name: '候选方案' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel').getByRole('table', { name: /候选方案$/ })).toBeInViewport()
  await expect(page.getByRole('heading', { name: '当前候选方案详情' })).toHaveCount(0)
  await page.getByRole('tab', { name: '尺寸明细' }).click()
  await page.evaluate(() => window.scrollTo(0, 0))
  const input = await page.locator('.workspace > .input-panel').boundingBox()
  const result = await page.locator('.workspace > .result-panel').boundingBox()
  expect(input).not.toBeNull()
  expect(result).not.toBeNull()
  expect(Math.abs(input!.y - result!.y)).toBeLessThanOrEqual(1)
  expect(input!.width).toBeGreaterThanOrEqual(340)
  expect(input!.width).toBeLessThanOrEqual(380)
  expect(await page.locator('.input-panel').evaluate((element) => getComputedStyle(element).position)).toBe('sticky')
  const preview = page.getByRole('region', { name: '三维预览', exact: true })
  const visual = (await preview.boundingBox())!
  const details = (await page.locator('.result-tabs-card').boundingBox())!
  const overview = (await page.getByRole('region', { name: '关键输出信息' }).boundingBox())!
  expect(visual.y).toBeGreaterThanOrEqual(overview.y + overview.height)
  expect(Math.abs(visual.y - details.y)).toBeLessThanOrEqual(1)
  expect(visual.x + visual.width).toBeLessThan(details.x)
  expect(visual.width / result!.width).toBeGreaterThanOrEqual(1 / 3)
  expect(visual.width / result!.width).toBeLessThanOrEqual(1 / 2)
  expect(Math.abs(visual.y + visual.height - details.y - details.height)).toBeLessThanOrEqual(1)
  expect(Math.abs(input!.y + input!.height - details.y - details.height)).toBeLessThanOrEqual(1)
  expect(details.y + details.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  expect(page.viewportSize()!.height - details.y - details.height).toBeLessThanOrEqual(24)
  const stage = await preview.locator('.final-carton-stage, .board-box-render-stage, .rack-stage').first().boundingBox()
  expect(stage).not.toBeNull()
  expect(stage!.height).toBeGreaterThanOrEqual(440)
  expect(visual.y + visual.height - stage!.y - stage!.height).toBeLessThanOrEqual(92)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await expect(page.getByRole('tablist', { name: '详细结果' })).toBeInViewport()
  await expect(page.getByRole('tabpanel').locator('.primary-dimension-cards')).toBeInViewport()
  await expect(page.locator('.input-panel .parameter-actions button')).toBeInViewport()
  await expect(page.getByText('查看坐标示意')).toHaveCount(0)
}

test('uses the desktop workbench for all four packaging plans', async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/')
  await expect(page.locator('.input-panel .constraint-summary')).toHaveCount(0)
  await page.getByRole('button', { name: '载入 MIA 壳体参考尺寸' }).click()
  await page.getByRole('button', { name: '生成包装方案' }).click()
  const workspace = (await page.locator('.workspace').boundingBox())!
  expect(workspace.x).toBeLessThanOrEqual(20)
  expect(page.viewportSize()!.width - workspace.x - workspace.width).toBeLessThanOrEqual(20)
  await expect(page.getByText('查看三维操作与三视图工程图')).toHaveCount(0)
  await expectWorkbenchLayout(page)
  await expect(page.getByRole('group', { name: '结果操作' })).toBeInViewport()

  await page.getByRole('button', { name: '总成纸箱包装' }).click()
  await page.getByRole('button', { name: '载入 MIA 总成参考尺寸' }).click()
  await expectWorkbenchLayout(page)

  await page.getByRole('button', { name: '围板箱包装' }).click()
  await page.getByRole('button', { name: '载入 KO11 演示参数' }).click()
  await page.getByRole('button', { name: '生成围板箱方案' }).click()
  await expectWorkbenchLayout(page)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await page.evaluate(() => window.scrollTo(0, 0))
  const compactPreview = (await page.getByRole('region', { name: '3D preview', exact: true }).boundingBox())!
  const compactDetails = (await page.locator('.result-tabs-card').boundingBox())!
  const compactInput = (await page.locator('.input-panel').boundingBox())!
  expect(Math.abs(compactInput.y + compactInput.height - compactDetails.y - compactDetails.height)).toBeLessThanOrEqual(1)
  expect(compactPreview.x + compactPreview.width).toBeLessThan(compactDetails.x)
  expect(Math.abs(compactPreview.y + compactPreview.height - compactDetails.y - compactDetails.height)).toBeLessThanOrEqual(1)
  expect(compactPreview.y + compactPreview.height).toBeLessThanOrEqual(720)
  expect(compactDetails.y + compactDetails.height).toBeLessThanOrEqual(720)
  await page.getByRole('button', { name: 'Switch to Chinese' }).click()
  await page.setViewportSize({ width: 1920, height: 1080 })

  await page.getByRole('button', { name: '料架包装' }).click()
  await page.getByRole('button', { name: '载入 X248 参考演示' }).click()
  await page.getByRole('button', { name: '生成料架方案' }).click()
  await expectWorkbenchLayout(page)

  await page.setViewportSize({ width: 1440, height: 720 })
  const parameterGroups = page.locator('.parameter-group > summary')
  await parameterGroups.filter({ hasText: '间隙参数' }).click()
  await parameterGroups.filter({ hasText: '包装结构' }).click()
  await parameterGroups.filter({ hasText: '高级约束' }).click()
  const parameters = page.locator('.parameter-scroll')
  const generate = page.getByRole('button', { name: '生成料架方案' })
  await generate.scrollIntoViewIfNeeded()
  const footerY = (await generate.boundingBox())!.y
  const parameterScroll = await parameters.evaluate(element => {
    element.scrollTop = element.scrollHeight
    return element.scrollTop
  })
  expect(parameterScroll).toBeGreaterThan(0)
  expect((await generate.boundingBox())!.y).toBeCloseTo(footerY, 0)
})

test('stacks the panels and wraps bilingual navigation on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '准备生成方案' })).toBeVisible()
  const panel = page.locator('.workspace > .input-panel')
  await expect(panel).toHaveCSS('position', 'sticky')
  await page.setViewportSize({ width: 1023, height: 800 })
  await expect(panel).toHaveCSS('position', 'static')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await page.getByRole('button', { name: 'Rack Packaging' }).click()
  await page.getByRole('button', { name: 'Load X248 reference demo' }).click()
  await page.getByLabel('Loading mode').selectOption('automatic')
  await page.getByRole('button', { name: 'Generate rack plan' }).click()
  await expect(page.getByRole('tab', { name: 'Candidate plans', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('table', { name: 'Rack candidate plans' })).toBeVisible()
  const input = await page.locator('.workspace > .input-panel').boundingBox()
  const result = await page.locator('.workspace > .result-panel').boundingBox()
  expect(input).not.toBeNull()
  expect(result).not.toBeNull()
  expect(result!.y).toBeGreaterThanOrEqual(input!.y + input!.height)
  const visual = (await page.getByRole('region', { name: '3D preview', exact: true }).boundingBox())!
  const details = (await page.locator('.result-tabs-card').boundingBox())!
  expect(details.y).toBeGreaterThanOrEqual(visual.y + visual.height)
  expect(await page.locator('.input-panel').evaluate((element) => getComputedStyle(element).position)).toBe('static')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('keeps the candidate table in the right panel with selection fixed on the left', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: '围板箱包装' }).click()
  await page.getByRole('button', { name: '载入 KO11 演示参数' }).click()
  await page.getByRole('button', { name: '生成围板箱方案' }).click()
  const table = page.getByRole('table', { name: '围板箱候选方案' })
  const preview = page.getByRole('region', { name: '三维预览', exact: true })
  const card = page.locator('.result-tabs-card')
  await expect(table.getByRole('columnheader').first()).toHaveText('操作')
  await expect(table.getByRole('columnheader', { name: '校验', exact: true })).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const tableBox = (await card.boundingBox())!
  const previewBox = (await preview.boundingBox())!
  expect(previewBox.x + previewBox.width).toBeLessThan(tableBox.x)
  expect(tableBox.y).toBeCloseTo(previewBox.y, 0)
  const wideTable = card.locator('.unified-candidates')
  expect((await wideTable.boundingBox())!.height).toBeGreaterThan(tableBox.height * .65)
  const firstRow = (await table.locator('tbody tr').first().boundingBox())!
  expect(firstRow.height).toBeLessThanOrEqual(80)
  expect(await wideTable.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await wideTable.evaluate(el => {
    const header = el.querySelector('thead th')!
    const top = header.getBoundingClientRect().top
    el.scrollTop = 150
    const sticky = el.scrollTop > 0 && Math.abs(header.getBoundingClientRect().top - top) < 1
    el.scrollTop = 0
    return sticky
  })).toBe(true)

  await expect(card.getByRole('heading', { name: '当前候选方案详情' })).toHaveCount(0)
  await expect(table.getByText('推荐', { exact: true })).toHaveCount(0)
  const next = table.locator('tr[data-current="false"]').first()
  const id = await next.getAttribute('data-candidate-id')
  const name = await next.locator('.candidate-plan-id').innerText()
  const outer = await next.locator('.candidate-dimensions').last().innerText()
  await next.getByRole('rowheader').click()
  await expect(table.locator('tr[data-current="true"]')).toHaveAttribute('data-candidate-id', id!)
  await expect(page.getByTestId('board-box-selected-candidate')).toHaveText(name)
  await expect(page.getByTestId('board-box-selected-candidate')).toHaveAttribute('data-candidate-id', id!)
  await expect(page.getByRole('region', { name: '关键输出信息' }).getByText(outer, { exact: true })).toBeVisible()

  await page.getByRole('tab', { name: '约束校验' }).click()
  await expect(page.getByRole('tabpanel').getByRole('region', { name: '约束校验' })).toBeVisible()
  await page.getByRole('tab', { name: '尺寸明细' }).click()
  await expect(page.getByRole('tabpanel').locator('.dimension-card strong').last()).toHaveText(outer)
  const sidePreview = (await preview.boundingBox())!
  const sideDetails = (await card.boundingBox())!
  expect(sidePreview.x + sidePreview.width).toBeLessThan(sideDetails.x)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await page.getByRole('tab', { name: 'Candidate plans', exact: true }).click()
  const englishTable = page.getByRole('table', { name: /candidate plans$/i })
  await expect(englishTable.getByRole('columnheader').first()).toHaveText('Action')
  await expect(englishTable.getByRole('columnheader', { name: 'Checks', exact: true })).toHaveCount(0)
  await expect(englishTable.getByText('Recommended', { exact: true })).toHaveCount(0)
  expect(await wideTable.evaluate(el => {
    const action = el.querySelector('tbody td:first-child')!
    const before = action.getBoundingClientRect().left
    el.scrollLeft = el.scrollWidth
    return el.scrollLeft > 0 && Math.abs(action.getBoundingClientRect().left - before) < 1
  })).toBe(true)
})
