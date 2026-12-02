import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { ko11DemoRequest } from '../domain/config'
import { calculateBoardBox } from '../engine/calculateBoardBox'
import type { BoardBoxCandidate } from '../domain/types'
import { boardBoxSvgDocument, BoardBoxVisualizations } from '../visualization/BoardBoxViews'
import { BoardBoxScene, boardBoxSceneGeometry } from '../visualization/BoardBoxScene'
import { resolvedBoardBoxInnerFootprint } from '../domain/resolvedInnerFootprint'
import { fromBoardBoxCandidate } from '../../presentation/presentationSpec'

afterEach(cleanup)

function ko11Candidate() {
  const result = calculateBoardBox({ ...ko11DemoRequest, selectionMode: 'specified-standard', specifiedQuantity: 4 })
  return result.candidates.find((candidate) => candidate.standard.id === 'WB-05' && candidate.orientation === 90 && candidate.installedLayerCount === 2)!
}

function ko11CandidateWithQuantity(quantity: number, palletBaseHeight = 120) {
  const result = calculateBoardBox({
    ...ko11DemoRequest,
    selectionMode: 'specified-standard',
    specifiedQuantity: quantity,
    rules: { ...ko11DemoRequest.rules, palletBaseHeight: { ...ko11DemoRequest.rules.palletBaseHeight, value: palletBaseHeight } },
  })
  return result.candidates.find((candidate) => candidate.standard.id === 'WB-05' && candidate.orientation === 90 && candidate.installedLayerCount === Math.ceil(quantity / 2))!
}

describe('board-box visualizations', () => {
  it('retains the full estimated inner footprint when the specified quantity leaves grid cells empty', () => {
    const result = calculateBoardBox({ ...ko11DemoRequest, selectionMode: 'specified-standard', specifiedQuantity: 1 })
    const candidate = result.candidates.find((item) => item.standard.id === 'WB-06' && item.orientation === 90 && item.installedLayerCount === 1)!
    expect(resolvedBoardBoxInnerFootprint(candidate).length).toBe(1400)
    expect(boardBoxSceneGeometry(candidate).innerOffset.length).toBe(30)
    expect(fromBoardBoxCandidate(candidate).placements[0].x).toBe(30 + candidate.placements[0].position.length)
  })
  it('draws the KO11 top plan and side view from its four placements and partitions', () => {
    const candidate = ko11Candidate()
    render(<BoardBoxVisualizations candidate={candidate} />)

    expect(screen.getAllByTestId('board-box-top-product')).toHaveLength(4)
    expect(screen.getAllByTestId('board-box-horizontal-board')).toHaveLength(1)
    expect(screen.getAllByTestId('board-box-vertical-board')).toHaveLength(2)
    expect(screen.getByTestId('board-box-top-inner-outline')).toBeInTheDocument()
    expect(screen.getByTestId('board-box-top-outer-outline')).toBeInTheDocument()
    expect(screen.getByTestId('board-box-side-view')).toHaveTextContent(String(candidate.outerDimensions.height))
    expect(screen.getByTestId('board-box-horizontal-dimension')).toHaveTextContent(String(candidate.horizontalBoard.length))
    expect(screen.getByTestId('board-box-vertical-dimension')).toHaveTextContent(String(candidate.verticalBoards[0].length))
  })

  it('keeps all SVG layers and the scene fallback synchronized when a different candidate is selected', async () => {
    const user = userEvent.setup()
    const candidate = ko11Candidate()
    const oneLayer: BoardBoxCandidate = { ...candidate, installedLayerCount: 1, outerDimensions: { ...candidate.outerDimensions, height: 650 }, placements: candidate.placements.slice(0, 2), partitions: candidate.partitions.filter((item) => item.layerIndex === 0 && item.kind !== 'horizontal-board') }
    const view = within(render(<BoardBoxVisualizations candidate={oneLayer} />).container)

    expect(view.getAllByTestId('board-box-top-product')).toHaveLength(2)
    expect(view.queryAllByTestId('board-box-horizontal-board')).toHaveLength(0)
    expect(view.getByTestId('board-box-side-view')).toHaveTextContent('650')
    expect(view.getAllByTestId('board-box-scene-product')).toHaveLength(2)
    await user.click(view.getByRole('button', { name: '内部显示' }))
    expect(view.getByRole('button', { name: '内部显示' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('switches the board-box scene from cutaway to a closed exterior', async () => {
    const user = userEvent.setup()
    const view = within(render(<BoardBoxVisualizations candidate={ko11Candidate()} />).container)
    expect(view.getByRole('button', { name: '成品外观' })).toHaveAttribute('aria-pressed', 'false')
    await user.click(view.getByRole('button', { name: '成品外观' }))
    expect(view.getByRole('button', { name: '成品外观' })).toHaveAttribute('aria-pressed', 'true')
    expect(view.queryByTestId('board-box-scene-product')).not.toBeInTheDocument()
  })

  it('exports the real outer and inner WB-05 footprints and bases the scene shell on the outer footprint', () => {
    const candidate = ko11Candidate()
    const svg = boardBoxSvgDocument(candidate)
    const geometry = boardBoxSceneGeometry(candidate)

    expect(svg).toContain('viewBox="0 0 1350 1150"')
    expect(svg).toContain('class="outer" x="0" y="0" width="1350" height="1150"')
    expect(svg).toContain('class="inner" x="30" y="30" width="1290" height="1090"')
    expect(svg).toContain(`class="product" x="${30 + candidate.placements[0].position.length}" y="${30 + candidate.placements[0].position.width}"`)
    expect(svg).not.toContain('width="1266"')
    expect(geometry.shellFootprint).toEqual({ length: 1350, width: 1150 })
    expect(geometry.innerFootprint).toEqual({ length: 1290, width: 1090 })
    expect(geometry.innerOffset).toEqual({ length: 30, width: 30 })
    expect(geometry.products[0].position[0]).toBeGreaterThan(-geometry.shellFootprint.length / 2)
  })

  it('places four KO11 render products on two levels around the actual horizontal separator', () => {
    const candidate = ko11Candidate()
    const original = JSON.stringify(candidate)
    const geometry = boardBoxSceneGeometry(candidate)

    expect(geometry.products.map((product) => product.layerIndex)).toEqual([0, 0, 1, 1])
    expect(geometry.horizontalBoards).toHaveLength(1)
    const lowerTop = Math.max(...geometry.products.filter((product) => product.layerIndex === 0).map((product) => product.position[1] + product.size[1] / 2))
    const upperBottom = Math.min(...geometry.products.filter((product) => product.layerIndex === 1).map((product) => product.position[1] - product.size[1] / 2))
    expect(geometry.horizontalBoards[0].position[1]).toBeGreaterThanOrEqual(lowerTop)
    expect(geometry.horizontalBoards[0].position[1]).toBeLessThanOrEqual(upperBottom)
    expect(JSON.stringify(candidate)).toBe(original)
  })

  it('keeps fixing devices out of the visual scene while preserving the candidate calculation', () => {
    const candidate = ko11CandidateWithQuantity(4)
    render(<BoardBoxScene candidate={candidate} />)

    expect(candidate.fixingDevices).toHaveLength(16)
    expect(screen.queryByTestId('board-box-fixing-device')).not.toBeInTheDocument()
    expect(screen.queryByText('固定装置概念示意，具体结构待工程确认')).not.toBeInTheDocument()
    expect(screen.queryByTestId('board-box-fixing-frame')).not.toBeInTheDocument()
    expect(screen.queryByText(/底部支撑/)).not.toBeInTheDocument()
  })

  it('uses the candidate pallet base and a display-only conceptual board for a zero-thickness interlayer', () => {
    const candidate = ko11CandidateWithQuantity(4, 150)
    const geometry = boardBoxSceneGeometry(candidate)
    render(<BoardBoxVisualizations candidate={candidate} />)

    expect(geometry.baseHeight).toBe(150)
    expect(geometry.products[0].position[1]).toBe(363)
    expect(geometry.horizontalBoards[0].size[1]).toBeGreaterThan(0)
    expect(geometry.horizontalBoards[0].conceptual).toBe(true)
    expect(screen.getAllByText('厚度待确认的水平层板示意')).toHaveLength(2)
    expect(screen.getByRole('region', { name: '围板箱三维示意' })).toHaveAttribute('data-pallet-base-height', '150')
    expect(screen.getAllByTestId('board-box-side-horizontal-board')).toHaveLength(2)
    expect(screen.getAllByTestId('board-box-side-horizontal-board').every((board) => board.getAttribute('data-display-only') === 'true')).toBe(true)
  })

  it('shows all six products in three equal layers without fixing-device visuals', () => {
    const candidate = ko11CandidateWithQuantity(6)
    render(<BoardBoxScene candidate={candidate} />)

    expect(screen.getAllByTestId('board-box-scene-product')).toHaveLength(6)
    expect(screen.queryByTestId('board-box-fixing-device')).not.toBeInTheDocument()
    expect(screen.queryByText(/产品 #7/)).not.toBeInTheDocument()
    expect(screen.getByTestId('board-box-scene-fallback')).toHaveAttribute('data-product-count', '6')
    expect(screen.getByTestId('board-box-scene-fallback')).toHaveAttribute('data-device-count', '0')
  })

  it('keeps centered candidate origins and leaves vertical partitions outside every product and fixing envelope in the top SVG', () => {
    const candidate = ko11Candidate()
    const geometry = boardBoxSceneGeometry(candidate)
    const spec = fromBoardBoxCandidate(candidate)
    render(<BoardBoxVisualizations candidate={candidate} />)

    const outer = candidate.standard.outerFootprint
    const inner = resolvedBoardBoxInnerFootprint(candidate)
    const offset = { length: (outer.length - inner.length) / 2, width: (outer.width - inner.width) / 2 }
    expect(spec.placements.map((item) => ({ x: item.x, z: item.z }))).toEqual(candidate.placements.map((item) => ({ x: offset.length + item.position.length, z: offset.width + item.position.width })))
    expect(geometry.products.map((item) => item.position[0])).toEqual(candidate.placements.map((item) => offset.length + item.position.length + item.dimensions.length / 2 - outer.length / 2))

    const overlap = (first: { x: number; z: number; length: number; width: number }, second: { x: number; z: number; length: number; width: number }) => first.x < second.x + second.length && first.x + first.length > second.x && first.z < second.z + second.width && first.z + first.width > second.z
    const occupied = [
      ...candidate.placements.map((item) => ({ x: item.position.length, z: item.position.width, length: item.dimensions.length, width: item.dimensions.width })),
      ...candidate.fixingDevices.map((item) => ({ x: item.position.length, z: item.position.width, length: item.dimensions.length, width: item.dimensions.width })),
    ]
    const panels = candidate.partitions.filter((item) => item.kind === 'vertical-A' || item.kind === 'vertical-B').map((item) => item.kind === 'vertical-A'
      ? { id: item.id, x: item.position.length, z: item.position.width, length: item.thickness!, width: item.spanLength! }
      : { id: item.id, x: item.position.length, z: item.position.width, length: item.spanLength!, width: item.thickness! })
    expect(panels.every((panel) => occupied.every((item) => !overlap(panel, item)))).toBe(true)
    expect(within(screen.getByTestId('board-box-top-view')).getAllByTestId('board-box-vertical-partition').map((item) => item.getAttribute('x'))).toEqual(panels.map((item) => String(item.x)))
  })

  it('offers a reference-style cutaway with optional callouts and a resettable view', async () => {
    const user = userEvent.setup()
    render(<BoardBoxVisualizations candidate={ko11Candidate()} />)

    expect(screen.getByText('围板箱三维结构图')).toBeInTheDocument()
    expect(screen.getByText('2 层 · 4 件')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '标注' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: '标注' }))
    expect(screen.getByRole('button', { name: '标注' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: '重置视角' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '大图预览' }))
    expect(screen.getByRole('button', { name: '关闭大图' })).toHaveAttribute('aria-expanded', 'true')
  })
})
