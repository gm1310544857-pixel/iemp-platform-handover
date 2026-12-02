import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vitest'
import App from './App'

afterEach(cleanup)

const hasChinese = /\p{Script=Han}/u

function untranslated(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const values: string[] = []
  while (walker.nextNode()) values.push(walker.currentNode.textContent?.trim() ?? '')
  for (const element of root.querySelectorAll('[aria-label], [title], [placeholder]')) {
    for (const attribute of ['aria-label', 'title', 'placeholder']) values.push(element.getAttribute(attribute) ?? '')
  }
  return [...new Set(values.filter(value => hasChinese.test(value)))]
}

it('switches the workbench language without resetting entered parameters', async () => {
  const user = userEvent.setup()
  render(<App />)

  const productLength = screen.getByLabelText('产品长度')
  await user.clear(productLength)
  await user.type(productLength, '1234.5')
  await user.click(screen.getByRole('button', { name: 'Switch to English' }))

  expect(screen.getByRole('heading', { name: 'Fuel Tank Packaging Design System' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Shell Carton Packaging' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Rack Packaging' })).toBeInTheDocument()
  expect(screen.getByLabelText('Product length')).toHaveValue(1234.5)
  expect(screen.getByRole('button', { name: 'Switch to Chinese' })).toBeInTheDocument()
})

it('renders every module without Chinese UI copy when English is active', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('button', { name: 'Switch to English' }))
  for (const moduleName of ['Shell Carton Packaging', 'Assembly Carton Packaging', 'Pallet Box Packaging', 'Rack Packaging']) {
    await user.click(screen.getByRole('button', { name: moduleName }))
    expect(screen.getByRole('heading', { name: 'Fuel tank information' })).toBeVisible()
    expect(screen.getByRole('main')).not.toHaveTextContent(/[\u4e00-\u9fff]/)
  }
})

it('does not expose the preset four-piece structural demo entry', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('button', { name: '围板箱包装' }))

  expect(screen.queryByRole('button', { name: '查看四件两层结构图示例' })).not.toBeInTheDocument()
  expect(screen.queryByText('先看三维结构效果')).not.toBeInTheDocument()
})

it('renders generated rack results entirely in English when English is active', async () => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('button', { name: '料架包装' }))
  await user.click(screen.getByRole('button', { name: '载入 X248 参考演示' }))
  await user.click(screen.getByRole('button', { name: 'Switch to English' }))
  await user.click(screen.getByRole('button', { name: 'Generate rack plan' }))

  expect(untranslated(screen.getByRole('main'))).toEqual([])
  await user.click(screen.getByRole('tab', { name: 'Loading layout' }))
  expect(screen.getByRole('rowheader', { name: /^Layer 1$/ })).toBeVisible()
  expect(untranslated(screen.getByRole('main'))).toEqual([])
})

it.each([
  ['壳体纸箱包装', '载入 MIA 壳体参考尺寸', 'Generate packaging plan'],
  ['总成纸箱包装', '载入 MIA 总成参考尺寸', 'Generate assembly carton plan'],
  ['围板箱包装', '载入 KO11 演示参数', 'Generate pallet box plan'],
])('localizes the generated results and every results tab for %s', async (module, demo, generate) => {
  const user = userEvent.setup()
  render(<App />)

  await user.click(screen.getByRole('button', { name: module }))
  await user.click(screen.getByRole('button', { name: demo }))
  await user.click(screen.getByRole('button', { name: 'Switch to English' }))
  await user.click(screen.getByRole('button', { name: generate }))
  expect(screen.getByRole('region', { name: 'Key output information' })).toBeVisible()
  expect(within(screen.getByRole('table', { name: /candidate plans$/i })).getByRole('rowheader', { name: /^Plan 01/ })).toBeVisible()
  const main = screen.getByRole('main')
  const untranslatedCopy = new Set(untranslated(main))
  for (const tab of within(main).getAllByRole('tab')) {
    await user.click(tab)
    for (const item of untranslated(main)) untranslatedCopy.add(item)
  }
  expect([...untranslatedCopy]).toEqual([])

  await user.click(screen.getByRole('button', { name: 'Expand preview' }))
  const dialog = screen.getByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Interior' }))
  expect(untranslated(dialog)).toEqual([])
  await user.click(within(dialog).getByRole('button', { name: 'Close preview' }))
  await user.click(screen.getByRole('button', { name: 'Switch to Chinese' }))
  expect(screen.getByRole('region', { name: '关键输出信息' })).toBeVisible()
})

it.each([
  ['Shell Carton Packaging', 'Generate packaging plan'],
  ['Assembly Carton Packaging', 'Generate assembly carton plan'],
  ['Pallet Box Packaging', 'Generate pallet box plan'],
  ['Rack Packaging', 'Generate rack plan'],
])('localizes validation messages for %s', async (module, generate) => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(screen.getByRole('button', { name: 'Switch to English' }))
  await user.click(screen.getByRole('button', { name: module }))
  const length = screen.getByRole('spinbutton', { name: 'Product length' })
  await user.clear(length)
  await user.click(screen.getByRole('button', { name: generate }))

  const alert = screen.getByRole('alert')
  expect(alert).toHaveTextContent(/must be|No feasible/)
  expect(untranslated(screen.getByRole('main'))).toEqual([])
})
