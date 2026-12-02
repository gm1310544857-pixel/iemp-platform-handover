import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { PackingCandidate, PackingResult } from '../domain/types'
import { PrintableReport } from '../components/PrintableReport'
import { ExportActions } from '../components/ExportActions'
import { OrthographicViews } from '../visualization/OrthographicViews'
import { PackingScene } from '../visualization/PackingScene'

const candidate: PackingCandidate = {
  id: 'S005',
  quantity: 2,
  orientation: { id: 'LWH+', sizeX: 100, sizeY: 50, sizeZ: 25, geometryKey: '100x50x25', forwardAxis: 'x', verticalProductAxis: 'height' },
  placements: [
    { productIndex: 1, positionX: 10, positionY: 20, positionZ: 5, orientationId: 'LWH+', layerIndex: 0, sizeX: 100, sizeY: 50, sizeZ: 25 },
    { productIndex: 2, positionX: 120, positionY: 20, positionZ: 5, orientationId: 'LWH+', layerIndex: 0, sizeX: 100, sizeY: 50, sizeZ: 25 },
  ],
  layerCount: 1,
  grid: { columns: 2, rows: 1, layers: 1 },
  innerDimensions: { length: 240, width: 90, height: 40 },
  outerDimensions: { length: 255, width: 105, height: 70 },
  utilization: 0.58,
  unitOuterVolume: 0.001,
  productNetWeight: 12,
  gaps: { front: 10, back: 10, left: 20, right: 20, top: 10, bottom: 5 },
  constraintResults: { longSide: true, shortSide: true, height: true, layers: true, sameOrientation: true, quantity: true, longestEdgeHorizontal: true },
  needsInterlayerSupport: false,
  warnings: ['外箱尺寸较大，请评估人工搬运'],
  engineeringStatus: '几何可行，工程待验证',
  evaluationScore: 0.9,
  recommendationReason: '测试方案',
}

const result: PackingResult = {
  recommendedCandidate: candidate,
  otherCandidates: [candidate],
  representativeCandidates: [candidate],
  rejectedSummary: [],
  searchComplete: true,
  searchedCandidates: 1,
  feasibleCandidates: 1,
  calculationTimestamp: '2026-10-19T08:00:00.000Z',
  inputSnapshot: {
    product: { id: 'Tank Shell', length: 100, width: 50, height: 25, weight: 6 },
    packingMode: 'specified', specifiedQuantity: 2,
    gaps: candidate.gaps,
    constraints: { maxLongSide: 2000, maxShortSide: 1200, maxHeight: 1200, preferredHeight: 1000, maxLayers: 3 },
    cartonStructure: { structureName: '测试纸箱', boardLayerCount: 7, boardThickness: 7.5, bottomThicknessMode: 'synchronized', isVerified: false },
    evaluationWeights: { quantity: 0.4, utilization: 0.3, unitVolume: 0.3 },
    searchBudget: 100,
  },
}

describe('packing visualization', () => {
  it('renders one product marker and one top-view rectangle per placement', () => {
    render(<><PackingScene candidate={candidate} /><OrthographicViews candidate={candidate} /></>)
    expect(screen.getAllByTestId('product-placement')).toHaveLength(2)
    expect(screen.getAllByTestId('top-view-product')).toHaveLength(2)
    expect(screen.getAllByTestId('front-view-product')).toHaveLength(2)
    expect(screen.getAllByTestId('side-view-product')).toHaveLength(2)
  })

  it('provides effective engineering display controls and keeps placement data unchanged while exploding', async () => {
    const user = userEvent.setup()
    const before = structuredClone(candidate.placements)
    const scene = within(render(<PackingScene candidate={candidate} />).container)

    expect(scene.getByRole('button', { name: '纸箱' })).toBeInTheDocument()
    expect(scene.getByRole('button', { name: '编号' })).toBeInTheDocument()
    expect(scene.getByRole('button', { name: '箭头' })).toBeInTheDocument()
    expect(scene.getByRole('button', { name: '尺寸' })).toBeInTheDocument()
    expect(scene.getByRole('button', { name: '预留' })).toBeInTheDocument()
    expect(scene.getByRole('button', { name: '重置视图' })).toBeInTheDocument()
    expect(scene.getByRole('button', { name: '爆炸视图' })).toBeInTheDocument()
    expect(scene.getByText(/产品为参数化外观示意，非真实油箱 CAD/)).toBeInTheDocument()
    expect(scene.getByText('外尺寸：255 × 105 × 70 mm')).toBeInTheDocument()
    expect(scene.getByTestId('professional-carton-body')).toBeInTheDocument()
    expect(scene.getByTestId('professional-pallet')).toBeInTheDocument()
    expect(scene.getAllByTestId('professional-product')).toHaveLength(candidate.placements.length)
    expect(scene.getAllByTestId('professional-foam-hint')).not.toHaveLength(0)
    expect(scene.queryByTestId('professional-interlayer-board')).not.toBeInTheDocument()

    await user.click(scene.getByRole('button', { name: '爆炸视图' }))
    expect(candidate.placements).toEqual(before)
    expect(scene.getAllByTestId('product-placement')[0]).toHaveAttribute('data-render-offset')
  })

  it('uses the actual layer count for selection and renders only the selected layer', async () => {
    const user = userEvent.setup()
    const twoLayerCandidate: PackingCandidate = {
      ...candidate,
      quantity: 3,
      layerCount: 2,
      placements: [
        ...candidate.placements,
        { productIndex: 3, positionX: 10, positionY: 20, positionZ: 40, orientationId: 'LWH+', layerIndex: 1, sizeX: 100, sizeY: 50, sizeZ: 25 },
      ],
    }
    const scene = within(render(<PackingScene candidate={twoLayerCandidate} />).container)

    expect(scene.getByRole('option', { name: '显示全部（2 层）' })).toBeInTheDocument()
    expect(scene.getByRole('option', { name: '第 1 层（2 件）' })).toBeInTheDocument()
    expect(scene.getByRole('option', { name: '第 2 层（1 件）' })).toBeInTheDocument()
    expect(scene.getAllByTestId('professional-interlayer-board')).toHaveLength(1)
    await user.selectOptions(scene.getByLabelText('显示层'), '1')
    expect(scene.getAllByTestId('product-placement')).toHaveLength(1)
    expect(scene.getByTestId('product-placement')).toHaveTextContent('产品 3')
  })

  it('uses the placement coordinates for the top SVG drawing', () => {
    render(<OrthographicViews candidate={candidate} />)
    const first = screen.getAllByTestId('top-view-product')[0]
    const second = screen.getAllByTestId('top-view-product')[1]
    expect(Number(second.getAttribute('x'))).toBeGreaterThan(Number(first.getAttribute('x')))
  })

  it('prints the input snapshot, candidate checks and placement coordinates', () => {
    render(<PrintableReport result={result} candidate={candidate} />)
    expect(screen.getByText('打印包装方案报告')).toBeInTheDocument()
    expect(screen.getByText('Tank Shell')).toBeInTheDocument()
    expect(screen.getByText('2 件')).toBeInTheDocument()
    expect(screen.getByText('几何可行，工程待验证')).toBeInTheDocument()
    expect(screen.getByText(/评分权重：装箱数量 0.4/)).toBeInTheDocument()
    expect(screen.getByText(/箱底有效厚度：7.5 mm/)).toBeInTheDocument()
    expect(screen.getByText(/搜索状态：完整搜索/)).toBeInTheDocument()
    expect(screen.getByText(/约束检查：长边：通过/)).toBeInTheDocument()
    expect(screen.getByText(/最长边水平摆放：通过/)).toBeInTheDocument()
    expect(screen.getByText(/产品 2：X=120 mm，Y=20 mm，Z=5 mm/)).toBeInTheDocument()
    expect(screen.getByText('外箱尺寸较大，请评估人工搬运')).toBeInTheDocument()
  })

  it('renders three non-blank engineering drawings with carton, dimensions, reserves and display switches', async () => {
    const user = userEvent.setup()
    const drawing = within(render(<OrthographicViews candidate={candidate} />).container)

    for (const view of ['top', 'front', 'side']) {
      expect(drawing.getByTestId(`${view}-view-carton`)).toBeInTheDocument()
      expect(drawing.getByTestId(`${view}-view-inner-dimensions`)).toHaveTextContent('内尺寸')
      expect(drawing.getByTestId(`${view}-view-outer-dimensions`)).toHaveTextContent('外尺寸')
      expect(drawing.getByTestId(`${view}-view-gaps`)).toHaveTextContent('预留')
      expect(drawing.getAllByTestId(`${view}-view-product`)).toHaveLength(candidate.placements.length)
    }

    expect(drawing.getAllByTestId(/-view-dimension-line$/)).not.toHaveLength(0)
    expect(drawing.getAllByTestId(/-view-gap-line$/)).not.toHaveLength(0)
    await user.click(drawing.getByRole('button', { name: '尺寸' }))
    await user.click(drawing.getByRole('button', { name: '预留' }))
    expect(drawing.queryAllByTestId(/-view-dimension-line$/)).toHaveLength(0)
    expect(drawing.queryAllByTestId(/-view-gap-line$/)).toHaveLength(0)
  })

  it('reports the board construction and actual product count on every layer', () => {
    const report = within(render(<PrintableReport result={result} candidate={candidate} />).container)

    expect(report.getByText(/纸板层数：7/)).toBeInTheDocument()
    expect(report.getByText(/纸板厚度：7.5 mm/)).toBeInTheDocument()
    expect(report.getByText('第 1 层：实际 2 件')).toBeInTheDocument()
    expect(report.getAllByTestId(/-view$/)).toHaveLength(3)
  })

  it('exports carton structure and all gap fields in CSV rows', async () => {
    const user = userEvent.setup()
    const originalCreateObjectUrl = URL.createObjectURL
    const originalRevokeObjectUrl = URL.revokeObjectURL
    const created: Blob[] = []
    URL.createObjectURL = (blob) => { if (blob instanceof Blob) created.push(blob); return 'blob:test' }
    URL.revokeObjectURL = () => undefined
    const click = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = () => undefined

    try {
      render(<ExportActions result={result} candidate={candidate} />)
      await user.click(screen.getByRole('button', { name: '导出 CSV' }))
      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(created[0])
      })
      expect(content).toContain('纸板层数')
      expect(content).toContain('纸板厚度')
      expect(content).toContain('箱身增量长')
      expect(content).toContain('预留前')
      expect(content).toContain('最长边水平摆放')
      expect(content).toContain('"通过"')
      expect(content).toContain('"测试纸箱"')
    } finally {
      URL.createObjectURL = originalCreateObjectUrl
      URL.revokeObjectURL = originalRevokeObjectUrl
      HTMLAnchorElement.prototype.click = click
    }
  })
})
