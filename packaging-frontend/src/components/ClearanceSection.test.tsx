import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import App from '../App'

afterEach(cleanup)

const directions = [
  '前侧预留距离', '后侧预留距离', '左侧预留距离',
  '右侧预留距离', '上方预留距离', '下方预留距离',
]

it.each([
  ['壳体纸箱包装', directions],
  ['总成纸箱包装', directions],
  ['料架包装', [...directions, '长度方向相邻间隙', '宽度方向相邻间隙']],
  ['围板箱包装', ['长度方向箱壁安装余量', '宽度方向箱壁安装余量', '顶部净空', '竖向隔板安装间隙']],
])('shows the shared clearance input style for %s in the engineering field order', (module, labels) => {
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: module }))
  const summary = screen.getByText('间隙参数', { selector: 'summary' })
  fireEvent.click(summary)
  const group = within(summary.parentElement!)
  const inputs = group.getAllByRole('spinbutton')
  expect(inputs.map(input => input.getAttribute('aria-label'))).toEqual(labels)
  for (const input of inputs) {
    expect(input).toHaveAttribute('step', 'any')
    expect(input.parentElement).toHaveTextContent('mm')
  }
  if (module === '围板箱包装') {
    const diagram = within(group.getByRole('img', { name: '围板箱安装余量与净空三维示意图' }))
    for (const label of ['长向箱壁余量', '宽向箱壁余量', '顶部净空', '竖向隔板安装间隙']) {
      expect(diagram.getByText(label, { exact: true })).toBeVisible()
    }
    expect(diagram.getByTestId('partition-installation-arrow')).toBeVisible()
  } else if (module === '料架包装') {
    const diagram = within(group.getByRole('img', { name: '料架预留距离三维示意图' }))
    expect(diagram.getByText('宽度方向相邻间隙')).toBeVisible()
    expect(diagram.getByText('长度方向相邻间隙')).toBeVisible()
    expect(diagram.getByTestId('rack-lengthwise-arrow')).toBeVisible()
    expect(diagram.getAllByTestId('rack-interlayer-arrow')).toHaveLength(2)
    expect(diagram.getByTestId('rack-bottom-contact')).toBeVisible()
    expect(diagram.getByText('默认 0 mm')).toBeVisible()
    expect(group.getByRole('spinbutton', { name: '下方预留距离' })).toHaveValue(0)
    expect(group.getByText(/下层油箱顶面到上层支撑底面/)).toBeVisible()
  } else {
    const diagram = within(group.getByRole('img', { name: `${module.replace('包装', '')}预留距离三维示意图` }))
    expect(diagram.getAllByTestId('clearance-dimension-arrow')).toHaveLength(6)
    for (const label of directions) expect(diagram.getByText(label, { exact: true })).toBeVisible()
  }
})
