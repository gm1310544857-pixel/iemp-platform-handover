import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import App from '../App'

afterEach(cleanup)

it.each([
  ['壳体纸箱包装', '指定件数', 'automatic'],
  ['围板箱包装', '实际产品数量', 'automatic'],
  ['料架包装', '指定总数量', 'specified'],
])('uses the same loading mode choices in %s', (module, quantityLabel, defaultMode) => {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: module }))
  const mode = screen.getByRole('combobox', { name: '装载模式' })
  expect(screen.getByRole('heading', { name: '装载要求' })).toBeVisible()
  expect(within(mode).getAllByRole('option').map(option => option.textContent))
    .toEqual(['自动推荐数量', '指定装载数量'])
  expect(mode).toHaveValue(defaultMode)
  expect(screen.queryAllByLabelText(quantityLabel)).toHaveLength(defaultMode === 'specified' ? 1 : 0)
  fireEvent.change(mode, { target: { value: 'specified' } })
  expect(screen.getByLabelText(quantityLabel)).toBeVisible()
  fireEvent.change(mode, { target: { value: 'automatic' } })
  expect(screen.queryByLabelText(quantityLabel)).not.toBeInTheDocument()
})

it('shows the fixed single-carton rule in the assembly loading mode field', () => {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '总成纸箱包装' }))
  const mode = screen.getByRole('combobox', { name: '装载模式' })
  expect(mode).toBeDisabled()
  expect(mode).toHaveDisplayValue('每箱固定 1 件')
})

it('automatically searches both rack orientations without an orientation selector', () => {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '料架包装' }))
  expect(screen.queryByLabelText('允许摆放方向')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '载入 X248 参考演示' }))
  fireEvent.change(screen.getByLabelText('装载模式'), { target: { value: 'automatic' } })
  fireEvent.click(screen.getByRole('button', { name: '生成料架方案' }))
  fireEvent.click(screen.getByRole('tab', { name: '候选方案' }))
  const table = within(screen.getByRole('table', { name: '料架候选方案' }))
  expect(table.getAllByText('0°').length).toBeGreaterThan(0)
  expect(table.getAllByText('90°').length).toBeGreaterThan(0)
})
