import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import type { PresentationSpec } from './presentationSpec'
import { FinalPresentation } from './FinalPresentation'
import { CartonPresentationScene } from './CartonPresentationScene'
import { calculateBoardBox } from '../board-box/engine/calculateBoardBox'
import { ko11DemoRequest } from '../board-box/domain/config'
import { fromBoardBoxCandidate } from './presentationSpec'

const spec: PresentationSpec = {
  kind: 'shell', title: '壳体纸箱包装', subtitle: '产品排列与箱体结构', candidateId: 'S-2',
  outerDimensions: { length: 255, width: 105, height: 70 },
  innerDimensions: { length: 240, width: 90, height: 40 }, innerStatus: '当前候选计算值',
  placements: [
    { id: '1', x: 17.5, y: 35, z: 27.5, length: 100, width: 50, height: 25, layerIndex: 0 },
    { id: '2', x: 127.5, y: 35, z: 27.5, length: 100, width: 50, height: 25, layerIndex: 0 },
  ],
  dividers: [], layerCount: 1,
  metrics: [{ label: '外尺寸', value: '255 × 105 × 70 mm' }, { label: '每箱数量', value: '2 件' }],
  logic: ['2 列 × 1 排 × 1 层', '统一朝向 LWH+'],
  conclusion: '每箱 2 件，共 1 层；工程待验证。',
  provenance: '产品外形为参数化示意；箱内摆放取自当前候选 placements。',
  engineeringStatus: '工程待验证',
  pending: ['箱盖结构待确认'],
}

afterEach(cleanup)

describe('final package presentation', () => {
  it('shows the shared result board without a coordinate illustration', () => {
    render(<FinalPresentation spec={spec} scene={<div>三维主图</div>} />)
    const board = screen.getByRole('region', { name: '壳体纸箱包装最终展示' })

    expect(within(board).getByText('S-2')).toBeInTheDocument()
    expect(within(board).getByText('三维主图')).toBeInTheDocument()
    expect(within(board).getByText('255 × 105 × 70 mm')).toBeInTheDocument()
    expect(within(board).getByText('每箱 2 件，共 1 层；工程待验证。')).toBeInTheDocument()
    expect(within(board).getByText('工程待验证')).toBeInTheDocument()
    expect(within(board).getByText('箱盖结构待确认')).toBeInTheDocument()
    expect(within(board).queryByText('查看坐标示意')).not.toBeInTheDocument()
    expect(within(board).queryAllByTestId('presentation-front-product')).toHaveLength(0)
  })

  it('shows three directions and lets the top view select the actual layer', async () => {
    const user = userEvent.setup()
    const twoLayers: PresentationSpec = { ...spec, layerCount: 2, placements: [...spec.placements, { ...spec.placements[0], id: '3', layerIndex: 1, y: 60 }], verticalDividers: [
      { id: 'a', x: 110, y: 30, z: 10, length: 5, width: 50, height: 20, layerIndex: 0 },
      { id: 'b', x: 110, y: 55, z: 10, length: 5, width: 50, height: 20, layerIndex: 1 },
    ] }
    render(<FinalPresentation spec={twoLayers} scene={<div>三维主图</div>} />)
    const board = screen.getByRole('region', { name: '壳体纸箱包装最终展示' })
    const views = within(board).getByRole('region', { name: '三个方向的装箱视图' })
    expect(within(views).getByText('正视图')).toBeInTheDocument()
    expect(within(views).getByText('侧视图')).toBeInTheDocument()
    expect(within(views).getByText('俯视图')).toBeInTheDocument()
    const top = within(views).getByRole('img', { name: /俯视图/ })
    expect(within(top).getAllByTestId('direction-fallback-product')).toHaveLength(1)
    expect(within(top).getAllByTestId('direction-fallback-panel')).toHaveLength(1)
    await user.selectOptions(within(views).getByLabelText('俯视查看层数'), '0')
    expect(within(top).getAllByTestId('direction-fallback-product')).toHaveLength(2)
    expect(within(top).getAllByTestId('direction-fallback-panel')).toHaveLength(1)
  })

  it.each(['shell', 'assembly'] as const)('provides board-box style controls for the %s carton', async (kind) => {
    const user = userEvent.setup()
    render(<CartonPresentationScene spec={{ ...spec, kind }} />)
    const scene = screen.getByRole('region', { name: '壳体纸箱包装三维示意' })

    expect(within(scene).getByRole('button', { name: '标注' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(scene).getAllByTestId('carton-scene-product')).toHaveLength(2)
    await user.click(within(scene).getByRole('button', { name: '成品外观' }))
    expect(within(scene).getByRole('button', { name: '成品外观' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(scene).queryByTestId('carton-scene-product')).not.toBeInTheDocument()
    await user.click(within(scene).getByRole('button', { name: '内部显示' }))
    expect(within(scene).getByRole('button', { name: '内部显示' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(scene).getAllByTestId('carton-scene-product')).toHaveLength(2)
    await user.click(within(scene).getByRole('button', { name: '标注' }))
    expect(within(scene).getByRole('button', { name: '标注' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(within(scene).getByRole('button', { name: '大图预览' }))
    const dialog = screen.getByRole('dialog', { name: '壳体纸箱包装三维示意' })
    expect(within(dialog).getByRole('button', { name: '关闭大图' })).toHaveAttribute('aria-expanded', 'true')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '大图预览' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('does not show calculated fixing devices in final-presentation fallback directions', () => {
    const result = calculateBoardBox({ ...ko11DemoRequest, selectionMode: 'specified-standard', specifiedQuantity: 4 })
    const candidate = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90 && item.installedLayerCount === 2)!
    const boardSpec = fromBoardBoxCandidate(candidate)
    render(<FinalPresentation spec={boardSpec} scene={<div>围板箱主图</div>} />)

    expect(screen.queryByTestId('direction-fallback-fixing-device')).not.toBeInTheDocument()
  })

  it('shows three equal two-product layers without fixing-device visuals in the final directions', () => {
    const result = calculateBoardBox({ ...ko11DemoRequest, selectionMode: 'specified-standard', specifiedQuantity: 6 })
    const candidate = result.candidates.find((item) => item.standard.id === 'WB-05' && item.orientation === 90 && item.installedLayerCount === 3)!
    const boardSpec = fromBoardBoxCandidate(candidate)
    render(<FinalPresentation spec={boardSpec} scene={<div>围板箱主图</div>} />)

    const directions = screen.getAllByRole('img', { name: /围板箱包装.*视图/ })
    expect(directions.map((item) => item.getAttribute('data-product-count'))).toEqual(['6', '6', '2'])
    expect(directions.map((item) => item.getAttribute('data-device-count'))).toEqual(['0', '0', '0'])
    expect(screen.queryByTestId('direction-fallback-fixing-device')).not.toBeInTheDocument()
  })
})
