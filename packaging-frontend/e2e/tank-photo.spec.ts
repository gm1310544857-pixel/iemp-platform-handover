import { expect, test, type Locator } from '@playwright/test'
import { selectFourPieceKo11Plan } from './ko11-fixture'

const modules = [
  { name: '壳体纸箱包装', preset: '载入 MIA 壳体参考尺寸', generate: '生成包装方案', portrait: true },
  { name: '总成纸箱包装', preset: '载入 MIA 总成参考尺寸', generate: '生成总成纸箱方案', portrait: false },
  { name: '围板箱包装', portrait: true },
  { name: '料架包装', preset: '载入 X248 参考演示', generate: '生成料架方案', portrait: false },
]

async function expectTankColor(canvas: Locator, color: 'orange' | 'blue') {
  await expect(canvas).toBeVisible()
  await expect.poll(async () => {
    const png = await canvas.screenshot()
    return canvas.page().evaluate(async ({ source, color }) => {
      const image = new Image()
      image.src = source
      await image.decode()
      const buffer = document.createElement('canvas')
      buffer.width = image.naturalWidth
      buffer.height = image.naturalHeight
      const context = buffer.getContext('2d')!
      context.drawImage(image, 0, 0)
      const { data } = context.getImageData(0, 0, buffer.width, buffer.height)
      let count = 0
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
        if (color === 'orange' ? r > 125 && r > 1.4 * g && g > 1.15 * b : b > 110 && b > 1.27 * r && g > 1.12 * r) count++
      }
      return count
    }, { source: 'data:image/png;base64,' + png.toString('base64'), color })
  }, { timeout: 12_000 }).toBeGreaterThan(20)
}

for (const module of modules) {
  test(`${module.name} can preview and apply a tank photo`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.goto('/')
    if (module.name !== modules[0].name) await page.getByRole('button', { name: module.name }).click()
    if (module.preset && module.generate) {
      await page.getByRole('button', { name: module.preset }).click()
      await page.getByRole('button', { name: module.generate }).click()
    } else await selectFourPieceKo11Plan(page)

    const controls = page.locator('.tank-model-group')
    await controls.locator('summary').click()
    await controls.getByRole('button', { name: '配置油箱外观图' }).click()
    const editor = page.getByRole('dialog', { name: '油箱外观与建模编辑' })
    const [width, height] = module.portrait ? [160, 300] : [300, 160]
    const base64 = await page.evaluate(([w, h]) => {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const context = canvas.getContext('2d')!
      context.fillStyle = 'white'
      context.fillRect(0, 0, w, h)
      context.fillStyle = '#e34b15'
      context.fillRect(20, 20, w - 40, h - 40)
      context.fillStyle = 'white'
      context.fillRect(w / 2 - 8, h / 2 - 8, 16, 16)
      return canvas.toDataURL('image/png').split(',')[1]
    }, [width, height])
    await editor.getByLabel('上传俯视图', { exact: true }).setInputFiles({ name: 'tank.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') })
    const output = editor.getByRole('img', { name: '处理结果' })
    await expect(output).toBeVisible()
    const pixels = await output.evaluate(async (image: HTMLImageElement) => {
      await image.decode()
      const canvas = document.createElement('canvas')
      const { naturalWidth: w, naturalHeight: h } = image
      canvas.width = w
      canvas.height = h
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      return [w, h, context.getImageData(0, 0, 1, 1).data[3], context.getImageData(w / 2, h / 2, 1, 1).data[3]]
    })
    expect(pixels[0]).toBeLessThan(width)
    expect(pixels[1]).toBeLessThan(height)
    expect(pixels.slice(2)).toEqual([0, 255])
    await editor.getByRole('button', { name: '顺时针旋转 90°' }).click()
    await expect(editor.getByLabel('旋转角度')).toHaveValue('90')
    await editor.getByRole('button', { name: '原图本色', exact: true }).click()
    await editor.getByRole('button', { name: '俯视', exact: true }).click()
    await expectTankColor(editor.locator('.tank-photo-live canvas'), 'orange')
    await editor.getByRole('button', { name: '应用到当前方案' }).click()
    await expect(editor).toHaveCount(0)
    await expect(controls.locator('.tank-model-summary')).toContainText('俯视图拉伸')
    await controls.getByRole('button', { name: '编辑外观模型' }).click()
    await editor.getByRole('button', { name: '清空并恢复默认模型' }).click()
    await editor.getByRole('button', { name: '应用到当前方案' }).click()
    await expect(controls.locator('.tank-model-summary')).toHaveCount(0)
  })
}

test('three-view modeling can inspect a single tank before viewing the packing', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await page.getByRole('button', { name: '总成纸箱包装' }).click()
  await page.getByRole('button', { name: '载入 MIA 总成参考尺寸' }).click()
  await page.getByRole('button', { name: '生成总成纸箱方案' }).click()
  const controls = page.locator('.tank-model-group')
  await controls.locator('summary').click()
  await controls.getByRole('button', { name: '配置油箱外观图' }).click()
  const editor = page.getByRole('dialog', { name: '油箱外观与建模编辑' })
  const status = editor.locator('.tank-photo-mode-status')
  await expect(status).toContainText('默认初始模型')
  const apply = editor.getByRole('button', { name: '应用到当前方案' })
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 240
    canvas.height = 160
    const context = canvas.getContext('2d')!
    context.fillStyle = '#3c81a7'
    context.fillRect(35, 28, 166, 106)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  for (const name of ['俯视图', '正视图', '端视图']) {
    await editor.getByRole('button', { name: new RegExp('^' + name) }).click()
    if (name === '正视图') {
      const upload = editor.getByRole('group', { name: '图片上传区' })
      await expect(upload).toBeVisible()
      const drop = await page.evaluateHandle((png) => {
        const transfer = new DataTransfer()
        const bytes = Uint8Array.from(atob(png), byte => byte.charCodeAt(0))
        transfer.items.add(new File([bytes], 'front.png', { type: 'image/png' }))
        return transfer
      }, image)
      await upload.dispatchEvent('dragover', { dataTransfer: drop })
      await expect(upload).toHaveAttribute('data-dragging', 'true')
      await upload.dispatchEvent('drop', { dataTransfer: drop })
      await expect(upload).not.toHaveAttribute('data-dragging', 'true')
      await expect(editor.getByRole('button', { name: /^端视图.*三视图可选/ })).toBeVisible()
      await drop.dispose()
    } else {
      await editor.getByLabel('上传' + name, { exact: true }).setInputFiles({
        name: name + '.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
      })
    }
    await expect(editor.getByRole('button', { name: new RegExp(name + '.*已上传') })).toBeVisible()
  }
  await expect(status).toContainText('已按三视图重建壳体')
  const preview = editor.locator('.tank-photo-live')
  await expect(preview).toHaveAttribute('data-tank-preview', 'single')
  await editor.getByRole('button', { name: '原图本色', exact: true }).click()
  const end = editor.getByRole('button', { name: '端视', exact: true })
  await end.click()
  await expect(end).toHaveAttribute('aria-pressed', 'true')
  await expectTankColor(preview.locator('canvas'), 'blue')
  await editor.getByRole('button', { name: '查看装箱' }).click()
  await expect(preview).toHaveAttribute('data-tank-preview', 'package')
  await editor.getByRole('button', { name: '查看单件' }).click()
  await expect(preview).toHaveAttribute('data-tank-preview', 'single')
  await apply.click()
  await expect(controls.locator('.tank-model-summary')).toContainText('三视图建模')
  await controls.getByRole('button', { name: '编辑外观模型' }).click()
  await expect(editor.getByRole('button', { name: /^正视图.*已上传/ })).toBeVisible()
  await expect(editor.getByRole('button', { name: /^端视图.*已上传/ })).toBeVisible()
})
