import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'

const modules = [
  ['壳体纸箱包装', '载入 MIA 壳体参考尺寸', '生成包装方案'],
  ['总成纸箱包装', '载入 MIA 总成参考尺寸', '生成总成纸箱方案'],
  ['围板箱包装', '载入 KO11 演示参数', '生成围板箱方案'],
  ['料架包装', '载入 X248 参考演示', '生成料架方案'],
] as const

for (const [module, loadDemo, generate] of modules) {
  test(`${module}只导出当前选中的方案`, async ({ page }, testInfo) => {
    await page.goto('/')
    await page.getByRole('button', { name: module, exact: true }).click()
    const exportWord = page.getByRole('button', { name: '导出 Word', exact: true })
    await expect(exportWord).toHaveCount(0)
    await page.getByRole('button', { name: loadDemo, exact: true }).click()
    await page.getByRole('button', { name: generate, exact: true }).click()

    const overview = page.getByRole('region', { name: '关键输出信息' })
    const reference = overview.locator('[data-candidate-id]')
    const previousId = await reference.getAttribute('data-candidate-id')
    if (module === '壳体纸箱包装') {
      await page.getByRole('table', { name: '壳体纸箱候选方案' })
        .locator('button[aria-pressed="false"]').first().click()
      await expect(reference).not.toHaveAttribute('data-candidate-id', previousId!)
      await page.getByLabel('产品长度', { exact: true }).fill('9999')
      await expect(page.getByText('输入参数已修改；图示仍对应上一次计算结果。')).toBeVisible()
    }
    if (module === '总成纸箱包装') {
      await page.getByRole('tab', { name: '托盘设计' }).click()
      await page.getByRole('spinbutton', { name: '堆叠层数' }).fill('2')
      await page.getByRole('spinbutton', { name: '产品总数量（件）' }).fill('25')
    }

    const candidateId = await reference.getAttribute('data-candidate-id')
    const candidateName = await reference.innerText()
    const dimensions = await overview.locator('.key-result-facts strong').allTextContents()
    await expect(exportWord).toBeEnabled()
    const [download] = await Promise.all([page.waitForEvent('download'), exportWord.click()])
    expect(download.suggestedFilename()).toContain(candidateName)
    expect(download.suggestedFilename()).toMatch(/\.docx$/)
    const output = testInfo.outputPath('plan.docx')
    await download.saveAs(output)

    const files = unzipSync(await readFile(output))
    const document = strFromU8(files['word/document.xml'])
    const header = strFromU8(files['word/header1.xml'])
    const footer = strFromU8(files['word/footer1.xml'])
    const styles = strFromU8(files['word/styles.xml'])
    expect(header).toContain('燃油箱包装设计规格书')
    expect(header).toContain('受控文件编号')
    expect(footer).toContain('NUMPAGES')
    expect(styles).toContain('宋体')
    expect(styles).toContain('Times New Roman')
    expect(styles).toContain('Verdana')
    expect(document).toContain('<w:highlight w:val="yellow"')
    for (const value of [module, candidateId, candidateName, ...dimensions,
      '修订记录', '包装规格', '分层装载', '约束校验', '托盘与码垛', '收货地址及联系人']) {
      expect(document).toContain(value)
    }
    expect(document).not.toContain('〔')
    expect(document).not.toContain('C250170')
    if (module === '壳体纸箱包装') {
      expect(document).toContain('上一次计算')
      expect(document).toContain('含盖外尺寸上限')
      expect(document).not.toContain('9999')
      expect(document).not.toContain(previousId)
    }
    if (module === '总成纸箱包装') {
      for (const value of ['1270 × 1140 × 820 mm', '25 箱', '7 托']) expect(document).toContain(value)
    }
    const diagram = files['word/media/packing-layout.png']
    expect(diagram?.length).toBeGreaterThan(2000)
    expect([...diagram!.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
  })
}

test('English mode exports pure English Word, CSV, and JSON documents', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Switch to English' }).click()
  await page.getByRole('button', { name: 'Load MIA shell reference dimensions' }).click()
  await page.getByRole('button', { name: 'Generate packaging plan', exact: true }).click()

  // 1. Export Word in English
  const [wordDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export Word', exact: true }).click(),
  ])
  expect(wordDownload.suggestedFilename()).toContain('Shell_Carton_Packaging')
  expect(wordDownload.suggestedFilename()).toMatch(/\.docx$/)
  expect(wordDownload.suggestedFilename()).not.toMatch(/[\u4e00-\u9fff]/)
  const wordPath = testInfo.outputPath('plan-en.docx')
  await wordDownload.saveAs(wordPath)
  const files = unzipSync(await readFile(wordPath))
  for (const part of ['word/header1.xml', 'word/footer1.xml', 'word/document.xml']) {
    const xml = strFromU8(files[part])
    const plain = xml.replace(/<[^>]+>/g, '')
    expect(plain, `${part} should not contain Chinese`).not.toMatch(/[\u4e00-\u9fff]/)
  }
  const docXml = strFromU8(files['word/document.xml'])
  expect(docXml).toContain('Packaging Specifications')
  expect(docXml).toContain('Shell Carton Packaging')
  expect(docXml).toContain('Pallet &amp; Stacking')
  expect(strFromU8(files['word/header1.xml'])).toContain('Fuel Tank Packaging Design Specification')

  // 2. Export CSV in English
  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV', exact: true }).click(),
  ])
  expect(csvDownload.suggestedFilename()).toBe('candidate-packaging-plans.csv')
  const csvPath = testInfo.outputPath('plans-en.csv')
  await csvDownload.saveAs(csvPath)
  const csvText = await readFile(csvPath, 'utf-8')
  expect(csvText).toContain('Carton body outer L (excl. lid)')
  expect(csvText).not.toMatch(/[\u4e00-\u9fff]/)

  // 3. Export JSON in English
  const [jsonDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export JSON', exact: true }).click(),
  ])
  expect(jsonDownload.suggestedFilename()).toMatch(/-packaging-plan\.json$/)
  const jsonPath = testInfo.outputPath('plan-en.json')
  await jsonDownload.saveAs(jsonPath)
  const jsonText = await readFile(jsonPath, 'utf-8')
  expect(jsonText).toContain('Pending manual confirmation')
  expect(jsonText).not.toMatch(/[\u4e00-\u9fff]/)

  // 4. Printable report in English
  const printable = page.getByTestId('printable-report')
  const printText = await printable.innerText()
  expect(printText).toContain('Packaging Plan Print Report')
  expect(printText).not.toMatch(/[\u4e00-\u9fff]/)
})
