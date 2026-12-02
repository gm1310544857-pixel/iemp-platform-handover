import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import App from '../App'
import { defaultPackingRequest } from '../modules/shell/domain/defaults'
import { calculatePacking } from '../modules/shell/engine/search'
import { calculateBoardBox } from '../modules/board-box/engine/calculateBoardBox'
import { createKo11DemoRequest } from '../modules/board-box/components/BoardBoxForm'
import { calculateRack } from '../modules/rack/calculateRack'
import { createX248Demo } from '../modules/rack/rackRequest'

afterEach(cleanup)
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const table = () => {
  fireEvent.click(screen.getByRole('tab', { name: '候选方案' }))
  const region = within(screen.getByRole('tabpanel'))
  const result = region.getByRole('table', { name: /候选方案$/ })
  expect(within(result).getAllByRole('columnheader').map(node => node.textContent))
    .toEqual(['操作', '方案', '装载', '朝向', '内尺寸', '外尺寸', '评价'])
  expect(screen.queryByText('待确认事项')).not.toBeInTheDocument()
  return result
}
const row = (table: HTMLElement, id: string) => {
  const match = within(table).getAllByRole('row').find(node => node.dataset.candidateId === id)
  expect(match).toBeDefined()
  return match!
}
const dimensions = (value: { length: number; width: number; height: number }) =>
  `${Math.max(value.length, value.width)} × ${Math.min(value.length, value.width)} × ${value.height} mm`
const assertData = (element: HTMLElement, orientation: string, size: string, inner: string, outer: string, label = orientation) => {
  const cells = within(element).getAllByRole('cell')
  expect(cells[2]).toHaveTextContent(label)
  const thumbnail = within(cells[2]).getByRole('img')
  expect(thumbnail).toHaveAttribute('data-orientation', orientation)
  expect(thumbnail).toHaveAttribute('data-size', size)
  expect(cells[3]).toHaveTextContent(inner)
  expect(cells[4]).toHaveTextContent(outer)
}

it('shows horizontal long side first for each shell candidate while preserving its actual orientation', () => {
  render(<App />)
  click('载入 MIA 壳体参考尺寸')
  fireEvent.change(screen.getByLabelText('装载模式'), { target: { value: 'specified' } })
  fireEvent.change(screen.getByLabelText('指定件数'), { target: { value: '5' } })
  click('生成包装方案')
  const result = calculatePacking({ ...defaultPackingRequest, packingMode: 'specified', specifiedQuantity: 5,
    product: { id: 'MIA 油箱壳体', length: 1085, width: 548.1, height: 296.8 } })
  const grid = table()
  const alternate = result.otherCandidates.find(item => item.innerDimensions.width > item.innerDimensions.length)!
  const alternateRow = row(grid, alternate.id)
  const { id, sizeX, sizeY, sizeZ } = alternate.orientation
  assertData(alternateRow, id, `${sizeX}×${sizeY}×${sizeZ}`, dimensions(alternate.innerDimensions), dimensions(alternate.outerDimensions))
  fireEvent.click(within(alternateRow).getByRole('button'))
  expect(screen.getByTestId('selected-candidate-id')).toHaveAttribute('data-candidate-id', alternate.id)
  expect(alternateRow).toHaveTextContent('已选')
  const overview = within(screen.getByRole('region', { name: '关键输出信息' }))
  expect(overview.getByText(dimensions(alternate.innerDimensions))).toBeVisible()
  expect(overview.getByText(dimensions(alternate.outerDimensions))).toBeVisible()
})

it('shows the computed single assembly carton with the fixed placement', () => {
  render(<App />)
  click('总成纸箱包装')
  click('载入 MIA 总成参考尺寸')
  click('生成总成纸箱方案')
  const [, candidate] = within(table()).getAllByRole('row')
  assertData(candidate, 'LWH+', '1248×549×309', '1255 × 555 × 320 mm', '1270 × 570 × 335 mm')
  expect(candidate).toHaveTextContent('已选')

  fireEvent.change(screen.getByLabelText('产品长度'), { target: { value: '400' } })
  const [, wideCandidate] = within(table()).getAllByRole('row')
  assertData(wideCandidate, 'LWH+', '400×549×309', '555 × 410 × 320 mm', '570 × 425 × 335 mm')
  fireEvent.click(screen.getByRole('tab', { name: '尺寸明细' }))
  expect(screen.getByTestId('assembly-required-inner-dimensions')).toHaveTextContent('555 × 410 × 320 mm')
})

it('uses the board-box loadable footprint and marks unrecorded internal height', () => {
  render(<App />)
  click('围板箱包装')
  click('载入 KO11 演示参数')
  click('生成围板箱方案')
  const expected = calculateBoardBox(createKo11DemoRequest()).candidates.find(item => item.standard.id === 'WB-05' && item.orientation === 90)!
  const candidate = row(table(), expected.id)
  assertData(candidate, 'WLH+', '525×976×426', '1290 × 1090 × - mm', dimensions(expected.outerDimensions))
  fireEvent.click(within(candidate).getByRole('button'))
  expect(screen.getByTestId('board-box-selected-candidate')).toHaveAttribute('data-candidate-id', expected.id)
})

it('shows calculated rack loading space and frame dimensions and updates the preview', () => {
  render(<App />)
  click('料架包装')
  click('载入 X248 参考演示')
  fireEvent.change(screen.getByLabelText('装载模式'), { target: { value: 'automatic' } })
  click('生成料架方案')
  const expected = calculateRack({ ...createX248Demo(), mode: 'automatic' }).candidates.find(item => item.layers.length === 3)!
  const candidate = row(table(), expected.id)
  const { length, width, height } = expected.product
  assertData(candidate, expected.orientation === 0 ? 'LWH+' : 'WLH+', `${length}×${width}×${height}`,
    dimensions(expected.inner), dimensions(expected.outer), `${expected.orientation}°`)
  fireEvent.click(within(candidate).getByRole('button'))
  expect(screen.getByRole('region', { name: '料架三维示意' })).toHaveTextContent(`3 层 · ${expected.quantity} 件`)
  const overview = within(screen.getByRole('region', { name: '关键输出信息' }))
  expect(overview.getByText(dimensions(expected.inner))).toBeVisible()
  expect(overview.getByText(dimensions(expected.outer))).toBeVisible()
  expect(overview.getByText('2*3')).toBeVisible()
  fireEvent.click(screen.getByRole('tab', { name: '尺寸明细' }))
  const details = within(screen.getByRole('tabpanel'))
  expect(details.getByText(dimensions(expected.inner))).toBeVisible()
  expect(details.getByText(dimensions(expected.outer))).toBeVisible()
})
