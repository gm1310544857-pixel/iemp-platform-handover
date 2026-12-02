import type { BoardBoxCandidate, BoardBoxDimensions2D, BoardBoxPartition } from '../domain/types'
import { resolvedBoardBoxInnerFootprint } from '../domain/resolvedInnerFootprint'
import { BoardBoxScene } from './BoardBoxScene'

export { resolvedBoardBoxInnerFootprint } from '../domain/resolvedInnerFootprint'

type Props = { candidate: BoardBoxCandidate }

const rounded = (value: number) => Number(value.toFixed(3))
const dimensionText = (value: number) => `${rounded(value)} mm`

function material(thickness: number | undefined, materialName: string | undefined) {
  return thickness !== undefined && materialName ? `${materialName} / ${thickness} mm` : '材料/厚度：待确认'
}

function displayHorizontalThickness(partition: BoardBoxPartition) {
  const actual = partition.dimensions?.height ?? partition.thickness ?? 0
  return actual > 0 ? actual : 5
}

function isConceptualHorizontalBoard(partition: BoardBoxPartition) {
  return (partition.dimensions?.height ?? partition.thickness ?? 0) <= 0
}

function TopPlan({ candidate }: Props) {
  const inner = resolvedBoardBoxInnerFootprint(candidate)
  const outer = candidate.standard.outerFootprint
  const scale = Math.max(inner.length, inner.width, 1)
  const margin = scale * 0.14
  const outerX = -((outer.length - inner.length) / 2)
  const outerY = -((outer.width - inner.width) / 2)
  const stroke = Math.max(1.5, scale * 0.003)
  const partitions = candidate.partitions.filter((item) => item.kind === 'vertical-A' || item.kind === 'vertical-B')
  return <figure className="board-box-view"><figcaption><strong>平面装载图（L × W）</strong><span>每个矩形均为当前候选 placements；虚线为实际竖向隔板</span></figcaption>
    <svg data-testid="board-box-top-view" role="img" aria-label="围板箱平面装载图" viewBox={`${-margin} ${-margin} ${inner.length + margin * 2} ${inner.width + margin * 2}`} preserveAspectRatio="xMidYMid meet">
      <rect data-testid="board-box-top-outer-outline" className="board-box-outer" x={outerX} y={outerY} width={outer.length} height={outer.width} strokeWidth={stroke} />
      <rect data-testid="board-box-top-inner-outline" className="board-box-inner" x="0" y="0" width={inner.length} height={inner.width} strokeWidth={stroke} />
      {candidate.placements.map((placement) => <g key={placement.id} opacity={placement.layerIndex === 0 ? 1 : 0.48}>
        <rect data-testid="board-box-top-product" className="board-box-product" x={placement.position.length} y={placement.position.width} width={placement.dimensions.length} height={placement.dimensions.width} strokeWidth={stroke} />
        <text x={placement.position.length + placement.dimensions.length / 2} y={placement.position.width + placement.dimensions.width / 2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.max(18, scale * 0.035)}>#{placement.productIndex + 1} · {placement.orientation}°</text>
      </g>)}
      {partitions.map((partition) => <PartitionLine key={partition.id} partition={partition} inner={inner} />)}
      <g className="board-box-dimension"><line x1="0" y1={inner.width + margin * 0.35} x2={inner.length} y2={inner.width + margin * 0.35} /><text x={inner.length / 2} y={inner.width + margin * 0.28} textAnchor="middle">内长 {dimensionText(inner.length)}；外长 {dimensionText(outer.length)}</text><line x1={inner.length + margin * 0.25} y1="0" x2={inner.length + margin * 0.25} y2={inner.width} /><text x={inner.length + margin * 0.32} y={inner.width / 2} transform={`rotate(-90 ${inner.length + margin * 0.32} ${inner.width / 2})`} textAnchor="middle">内宽 {dimensionText(inner.width)}；外宽 {dimensionText(outer.width)}</text></g>
      <text x={inner.length / 2} y={-margin * 0.45} textAnchor="middle">边缘余量与实际相邻间隙：长 {dimensionText(candidate.actualGaps.length)} · 宽 {dimensionText(candidate.actualGaps.width)}</text>
    </svg>
  </figure>
}

function PartitionLine({ partition, inner }: { partition: BoardBoxPartition; inner: BoardBoxDimensions2D }) {
  const thickness = Math.max(partition.thickness ?? partition.dimensions?.height ?? 0, 2)
  if (partition.kind === 'vertical-A') return <rect data-testid="board-box-vertical-partition" className="board-box-partition-line" x={partition.position.length} y={partition.position.width} width={thickness} height={partition.spanLength ?? inner.width} />
  return <rect data-testid="board-box-vertical-partition" className="board-box-partition-line" x={partition.position.length} y={partition.position.width} width={partition.spanLength ?? inner.length} height={thickness} />
}

function LayerElevationView({ candidate, axis }: Props & { axis: 'length' | 'width' }) {
  const inner = resolvedBoardBoxInnerFootprint(candidate)
  const outerHeight = candidate.outerDimensions.height
  const horizontal = axis === 'length' ? inner.length : inner.width
  const dimension = axis === 'length' ? 'L' : 'W'
  const title = axis === 'length' ? '分层侧视图（L × H）' : '分层正视图（W × H）'
  const horizontals = candidate.partitions.filter((item) => item.kind === 'horizontal-board')
  const panels = candidate.partitions.filter((item) => item.kind === 'vertical-A' || item.kind === 'vertical-B')
  const testId = axis === 'length' ? 'board-box-side-view' : 'board-box-front-view'
  const productTestId = axis === 'length' ? 'board-box-side-product' : 'board-box-front-product'
  const baseY = outerHeight - candidate.palletBaseHeight
  const margin = Math.max(horizontal, outerHeight) * 0.12
  const coordinate = (value: { length: number; width: number }) => axis === 'length' ? value.length : value.width
  const extent = (value: { length: number; width: number }) => axis === 'length' ? value.length : value.width
  return <figure className="board-box-view"><figcaption><strong>{title}</strong><span>托盘底座 {candidate.palletBaseHeight} mm；实际装载、竖向/水平隔板及顶部空间</span></figcaption>
    <svg data-testid={testId} role="img" aria-label={`围板箱${axis === 'length' ? '分层侧视' : '分层正视'}图`} viewBox={`${-margin} ${-margin} ${horizontal + margin * 2} ${outerHeight + margin * 2}`} preserveAspectRatio="xMidYMid meet">
      <rect className="board-box-outer" x="0" y="0" width={horizontal} height={outerHeight} />
      <rect data-testid="board-box-scene-base" className="board-box-base" x="0" y={baseY} width={horizontal} height={candidate.palletBaseHeight} />
      <rect className="board-box-lid" x="0" y="0" width={horizontal} height={candidate.standard.heightRules.lidHeightDelta} />
      {candidate.placements.map((placement) => { const y = baseY - placement.position.height - placement.dimensions.height; const x = coordinate(placement.position); const width = extent(placement.dimensions); return <g key={placement.id}><rect data-testid={productTestId} className="board-box-product" x={x} y={y} width={width} height={placement.dimensions.height} /><text x={x + width / 2} y={y + placement.dimensions.height / 2} textAnchor="middle" dominantBaseline="middle">#{placement.productIndex + 1}</text></g> })}
      {horizontals.map((partition) => { const thickness = displayHorizontalThickness(partition); const displayOnly = isConceptualHorizontalBoard(partition); return <g key={partition.id}><rect data-testid="board-box-side-horizontal-board" data-display-only={displayOnly || undefined} className="board-box-horizontal" x="0" y={baseY - partition.position.height - thickness / 2} width={horizontal} height={thickness} />{displayOnly && <text x={horizontal / 2} y={baseY - partition.position.height - thickness}>厚度待确认的水平层板示意</text>}</g> })}
      {panels.map((panel) => { const thickness = Math.max(panel.thickness ?? panel.dimensions?.height ?? 0, 2); const y = baseY - panel.position.height - (panel.panelHeight ?? 0); const x = axis === 'length' ? panel.kind === 'vertical-A' ? panel.position.length : panel.position.length : panel.kind === 'vertical-A' ? panel.position.width : panel.position.width; const width = axis === 'length' ? panel.kind === 'vertical-A' ? thickness : panel.spanLength ?? inner.length : panel.kind === 'vertical-A' ? panel.spanLength ?? inner.width : thickness; return <rect key={panel.id} className="board-box-vertical" x={x} y={y} width={width} height={panel.panelHeight ?? 0} /> })}
      <text x={horizontal + margin * 0.38} y={outerHeight / 2} transform={`rotate(-90 ${horizontal + margin * 0.38} ${outerHeight / 2})`} textAnchor="middle">外高 {dimensionText(outerHeight)}</text>
      <text x={horizontal / 2} y={-margin * 0.35} textAnchor="middle">理论高度 {dimensionText(candidate.theoreticalOuterHeight)}；顶部空间/顶盖待工程确认</text>
    </svg>
  </figure>
}

function BoardDimensionViews({ candidate }: Props) {
  const vertical = candidate.verticalBoards.filter((item) => item.quantity > 0)
  const h = candidate.horizontalBoard
  return <section className="board-box-dimension-views" aria-label="隔板尺寸图"><figure><figcaption><strong>水平隔板尺寸图</strong><span>{material(h.thickness, h.material)}</span></figcaption><svg data-testid="board-box-horizontal-dimension" role="img" aria-label="水平隔板尺寸" viewBox="0 0 360 180"><rect x="55" y="44" width="230" height="82" className="board-box-horizontal" /><text x="170" y="35" textAnchor="middle">长 {dimensionText(h.length)}</text><text x="300" y="85" transform="rotate(-90 300 85)" textAnchor="middle">宽 {dimensionText(h.width)}</text><text x="170" y="158" textAnchor="middle">数量 {h.quantity}；{material(h.thickness, h.material)}</text></svg></figure><figure><figcaption><strong>竖向隔板尺寸图</strong><span>按实际实例数量统计</span></figcaption><svg data-testid="board-box-vertical-dimension" role="img" aria-label="竖向隔板尺寸" viewBox="0 0 360 180">{vertical.length ? vertical.map((item, index) => <g key={item.type} transform={`translate(${index * 170} 0)`}><rect x="46" y="38" width="88" height="92" className="board-box-vertical" /><text x="90" y="28" textAnchor="middle">{item.type} 长 {dimensionText(item.length)}</text><text x="150" y="85" transform="rotate(-90 150 85)" textAnchor="middle">高 {dimensionText(item.height)}</text><text x="90" y="158" textAnchor="middle">{item.quantity} 件；{material(item.thickness, item.material)}</text></g>) : <text x="180" y="90" textAnchor="middle">未启用或当前候选无需竖向隔板</text>}</svg></figure></section>
}

/** Stable SVG export even when the visual component is not currently mounted. */
export function boardBoxSvgDocument(candidate: BoardBoxCandidate): string {
  const inner = resolvedBoardBoxInnerFootprint(candidate)
  const outer = candidate.standard.outerFootprint
  const offset = { length: (outer.length - inner.length) / 2, width: (outer.width - inner.width) / 2 }
  const products = candidate.placements.map((item) => `<rect class="product" x="${offset.length + item.position.length}" y="${offset.width + item.position.width}" width="${item.dimensions.length}" height="${item.dimensions.width}"/><text x="${offset.length + item.position.length + item.dimensions.length / 2}" y="${offset.width + item.position.width + item.dimensions.width / 2}">#${item.productIndex + 1} ${item.orientation}deg</text>`).join('')
  const partitions = candidate.partitions.filter((item) => item.kind === 'vertical-A' || item.kind === 'vertical-B').map((item) => { const thickness = Math.max(item.thickness ?? item.dimensions?.height ?? 0, 2); return item.kind === 'vertical-A' ? `<rect class="partition" x="${offset.length + item.position.length}" y="${offset.width + item.position.width}" width="${thickness}" height="${item.spanLength ?? inner.width}"/>` : `<rect class="partition" x="${offset.length + item.position.length}" y="${offset.width + item.position.width}" width="${item.spanLength ?? inner.length}" height="${thickness}"/>` }).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${outer.length} ${outer.width}" role="img"><style>.outer{fill:#f7e9cf;stroke:#764d27;stroke-width:8}.inner{fill:#fff;stroke:#174f77;stroke-width:5}.product{fill:#a9cfe1;stroke:#174f77;stroke-width:4}.partition{fill:#d9c1ad;stroke:#b05a2a;stroke-width:3;stroke-dasharray:12 8}text{font-family:Arial;font-size:28px;text-anchor:middle;dominant-baseline:middle}</style><rect class="outer" x="0" y="0" width="${outer.length}" height="${outer.width}"/><rect class="inner" x="${offset.length}" y="${offset.width}" width="${inner.length}" height="${inner.width}"/>${products}${partitions}</svg>`
}

export function BoardBoxViews({ candidate }: Props) {
  return <section className="board-box-views" aria-label="围板箱二维图"><TopPlan candidate={candidate} /><LayerElevationView candidate={candidate} axis="length" /><LayerElevationView candidate={candidate} axis="width" /><BoardDimensionViews candidate={candidate} /></section>
}

export function BoardBoxVisualizations({ candidate }: Props) {
  return <section className="board-box-visualizations"><BoardBoxScene candidate={candidate} /><BoardBoxViews candidate={candidate} /></section>
}
